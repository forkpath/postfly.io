import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { INestApplication } from '@nestjs/common'
import type { AssetCreatedPayload, AssetType, DocChangedPayload } from '@libs/asset-contract'
import type { EventEnvelopeV1 } from '@libs/platform-contract'
import type { PublicFetch } from '~/jobs/ingest-image.job'
import type { VideoFetch } from '~/jobs/video-fetch'
import type { PushMessage, PushSender } from '~/notify/push-sender'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { Test } from '@nestjs/testing'

import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3'
import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  ASSET_CREATED_EVENT,
  assetStorageKey,
  DOC_CHANGED_EVENT,
  DOC_MIME,
  JOB_FINISHED_EVENT,
  JOB_QUEUES,
  JOB_UPDATED_EVENT,
  jobQueueName,
  jobUpdatedPayloadSchema,
  WEB_CLIP_META_NAME
} from '@libs/asset-contract'
import { docJsonToState, docStateToJson } from '@libs/doc-schema'
import { DocContentDao } from '@libs/mongo-dao'
import { Prisma, prisma } from '@libs/pg-dao'
import { isEventEnvelopeV1, PLATFORM_EVENT_EXCHANGE, PULSE_ORGANIZATION_EVENTS_CHANNEL } from '@libs/platform-contract'
import { ASSET_SEARCH_INDEX, AssetSearchIndex } from '@libs/server-elasticsearch'
import { RedisService } from '@libs/server-redis'
import { createIdentity, createOrganization } from '@libs/testing-server'

import { AppModule } from '~/app/app.module'
import { ingestedIds, PUBLIC_FETCH } from '~/jobs/ingest-image.job'
import { jobDispatchMessage } from '~/jobs/job-dispatch'
import { JobScheduler } from '~/jobs/job-scheduler'
import { fetchPublic, isPublicAddress } from '~/jobs/public-fetch'
import { SearchIndexer } from '~/jobs/search-indexer'
import { TrashPurger } from '~/jobs/trash-purger'
import { VIDEO_FETCH, VideoFetchError } from '~/jobs/video-fetch'
import { jobFinishedEnvelope } from '~/notify/job-finished.publisher'
import { PUSH_SENDER } from '~/notify/push-sender'

describe('Worker job queues with real RabbitMQ, PostgreSQL, Redis, object storage and ffprobe', () => {
  let app: INestApplication
  let amqp: AmqpConnection
  let storage: S3Client
  let userId: string
  let organizationId: string
  let otherOrganizationId: string
  const bucket = process.env['STORAGE_BUCKET'] as string
  const fixtures = mkdtempSync(join(tmpdir(), 'postfly-worker-media-'))
  const updates: Array<{ organizationId?: string; jobId: string; status: string; progress: number }> = []
  // A website for the ingest job to download from. It is on this machine, which the worker's
  // guard refuses; a test that wants the download to happen lets this one address through.
  let website: Server
  let websiteOrigin = ''
  const site = { reachable: false, requests: [] as string[], image: Buffer.alloc(0) as Buffer }
  const guardedFetch: PublicFetch = (address, options) =>
    fetchPublic(
      address,
      site.reachable
        ? { ...options, allowAddress: candidate => candidate === '127.0.0.1' || isPublicAddress(candidate) }
        : options
    )

  // The download of a page's video. The sites themselves are not visited from a test: this stands
  // where yt-dlp stands and leaves a real video file behind.
  const videos = { requests: [] as string[], file: Buffer.alloc(0) as Buffer, refuse: false }
  const fakeVideoFetch: VideoFetch = async (address, options) => {
    videos.requests.push(address)
    if (videos.refuse) throw new VideoFetchError('video_unavailable', 'Private video', false)
    const path = join(options.directory, 'video.mp4')
    writeFileSync(path, videos.file)
    return { path, contentType: 'video/mp4', sizeBytes: videos.file.length, title: 'Harbor at dawn' }
  }

  // Where the push service stands: what would have been sent to phones is kept here.
  const pushes: PushMessage[] = []
  const fakePushSender: PushSender = {
    enabled: true,
    send: async messages => {
      pushes.push(...messages)
      return { unregistered: [] }
    }
  }

  function fixture(name: string, args: string[]): Buffer {
    const path = join(fixtures, name)
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, path])
    return readFileSync(path)
  }

  /** The rows and the object a finished upload leaves behind, exactly as engine writes them. */
  async function uploaded(input: { type: AssetType; mime: string; filename: string; bytes?: Buffer; owner?: string }) {
    const assetId = randomUUID()
    const versionId = randomUUID()
    const jobId = randomUUID()
    const owner = input.owner ?? organizationId
    const storageKey = assetStorageKey({ organizationId: owner, assetId, versionId, filename: input.filename })
    // Text is always stored with its bytes; other types may be left out to play a missing object.
    const bytes = input.bytes ?? (input.type === 'doc' ? Buffer.from(`${input.filename} ${assetId}`) : undefined)
    if (bytes) {
      await storage.send(
        new PutObjectCommand({ Bucket: bucket, Key: storageKey, Body: bytes, ContentType: input.mime })
      )
    }
    const sizeBytes = bytes?.length ?? 1
    await prisma.asset.create({
      data: {
        id: assetId,
        organizationId: owner,
        userId,
        type: input.type,
        title: input.filename,
        source: 'upload',
        status: 'processing',
        mime: input.mime,
        sizeBytes,
        versions: {
          create: {
            id: versionId,
            organizationId: owner,
            userId,
            kind: 'original',
            storageKey,
            mime: input.mime,
            sizeBytes
          }
        },
        jobs: { create: { id: jobId, organizationId: owner, userId, type: 'media.extract-metadata', status: 'queued' } }
      }
    })
    return { assetId, versionId, jobId, type: input.type }
  }

  function created(
    target: { assetId: string; versionId: string; jobId: string; type: AssetType },
    actorOrganizationId = organizationId
  ): EventEnvelopeV1<AssetCreatedPayload> {
    return {
      id: target.jobId,
      type: ASSET_CREATED_EVENT,
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId: randomUUID(),
      actor: { userId, organizationId: actorOrganizationId },
      payload: { ...target, source: 'upload', projectId: null }
    }
  }
  const publish = (envelope: EventEnvelopeV1<AssetCreatedPayload>) =>
    amqp.publish(PLATFORM_EVENT_EXCHANGE, ASSET_CREATED_EVENT, envelope, { persistent: true, messageId: envelope.id })
  const job = (id: string) => prisma.job.findUniqueOrThrow({ where: { id } })
  const asset = (id: string) => prisma.asset.findUniqueOrThrow({ where: { id } })
  const inbox = (id: string) =>
    prisma.inboxMessage.findUnique({
      where: { consumer_messageId: { consumer: 'worker.jobs.media.v1', messageId: id } }
    })
  const statusesOf = (jobId: string) => updates.filter(update => update.jobId === jobId).map(update => update.status)

  beforeAll(async () => {
    storage = new S3Client({
      region: process.env['STORAGE_REGION'] || 'us-east-1',
      endpoint: process.env['STORAGE_END_POINT'],
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env['STORAGE_ACCESS_KEY_ID'] as string,
        secretAccessKey: process.env['STORAGE_ACCESS_KEY_SECRET'] as string
      }
    })
    await storage.send(new CreateBucketCommand({ Bucket: bucket })).catch(error => {
      if (error?.name !== 'BucketAlreadyOwnedByYou') throw error
    })

    website = createServer((request, response) => {
      site.requests.push(`${request.url} referer=${request.headers.referer ?? ''}`)
      if (request.url === '/photos/harbor.png' || /^\/clip\/[1-5]\.png$/.test(request.url ?? '')) {
        response.writeHead(200, { 'content-type': 'image/png' }).end(site.image)
      } else if (request.url === '/page.html') {
        response.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>')
      } else {
        response.writeHead(404).end()
      }
    })
    await new Promise<void>(resolve => website.listen(0, '127.0.0.1', resolve))
    websiteOrigin = `http://127.0.0.1:${(website.address() as AddressInfo).port}`

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PUBLIC_FETCH)
      .useValue(guardedFetch)
      .overrideProvider(VIDEO_FETCH)
      .useValue(fakeVideoFetch)
      .overrideProvider(PUSH_SENDER)
      .useValue(fakePushSender)
      .compile()
    app = moduleRef.createNestApplication({ logger: false, abortOnError: false })
    await app.listen(0, '127.0.0.1')
    amqp = app.get(AmqpConnection)

    const user = await createIdentity()
    userId = user.id
    organizationId = (await createOrganization(user.id)).id
    otherOrganizationId = (await createOrganization(user.id)).id

    // Listen where pulse listens: this is what a connected client would be sent.
    const subscriber = app.get(RedisService).subClient
    await subscriber.subscribe(PULSE_ORGANIZATION_EVENTS_CHANNEL)
    subscriber.on('message', (_channel: string, raw: string) => {
      const envelope: unknown = JSON.parse(raw)
      if (!isEventEnvelopeV1(envelope) || envelope.type !== JOB_UPDATED_EVENT) return
      const payload = jobUpdatedPayloadSchema.parse(envelope.payload)
      updates.push({ organizationId: envelope.actor.organizationId, ...payload })
    })
  })

  afterAll(async () => {
    await app?.close()
    await prisma.$disconnect()
    storage?.destroy()
    website?.closeAllConnections()
    website?.close()
    rmSync(fixtures, { recursive: true, force: true })
  })

  it('declares one queue and one dead-letter queue per queue group', async () => {
    for (const queue of JOB_QUEUES.map(jobQueueName)) {
      expect((await amqp.channel.checkQueue(queue)).consumerCount, queue).toBe(1)
      expect((await amqp.channel.checkQueue(`${queue}.dlq`)).messageCount, queue).toBe(0)
    }
  })

  it('extracts image dimensions, marks the asset ready and announces every job state', async () => {
    const target = await uploaded({
      type: 'image',
      mime: 'image/png',
      filename: 'cover.png',
      bytes: fixture('cover.png', ['-f', 'lavfi', '-i', 'testsrc=size=64x48', '-frames:v', '1'])
    })
    await publish(created(target))

    await expect.poll(async () => (await job(target.jobId)).status).toBe('succeeded')
    expect(await job(target.jobId)).toMatchObject({ progress: 100, attempts: 1, error: null })
    expect(await asset(target.assetId)).toMatchObject({ status: 'ready', width: 64, height: 48, durationMs: null })
    await expect.poll(async () => (await inbox(target.jobId))?.status).toBe('processed')

    // One announcement per step: started, probed, fingerprinted, thumbnail drawn, done.
    await expect.poll(() => statusesOf(target.jobId)).toEqual(['running', 'running', 'running', 'running', 'succeeded'])
    expect(
      updates.filter(update => update.jobId === target.jobId).every(update => update.organizationId === organizationId)
    ).toBe(true)

    // The same message again changes nothing: it was already processed.
    await publish(created(target))
    await publish(created(await uploaded({ type: 'doc', mime: 'text/markdown', filename: 'barrier.md' })))
    await expect.poll(async () => (await amqp.channel.checkQueue('jobs.media')).messageCount).toBe(0)
    expect((await job(target.jobId)).attempts).toBe(1)
  })

  it('reads duration from video and audio, and accepts text without probing', async () => {
    const video = await uploaded({
      type: 'video',
      mime: 'video/mp4',
      filename: 'teaser.mp4',
      bytes: fixture('teaser.mp4', [
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=320x180:rate=10',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440',
        '-t',
        '1',
        '-pix_fmt',
        'yuv420p'
      ])
    })
    const audio = await uploaded({
      type: 'audio',
      mime: 'audio/wav',
      filename: 'voice.wav',
      bytes: fixture('voice.wav', ['-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '2'])
    })
    const note = await uploaded({ type: 'doc', mime: 'text/markdown', filename: 'note.md', bytes: Buffer.from('# hi') })
    await Promise.all([video, audio, note].map(target => publish(created(target))))

    for (const target of [video, audio, note]) {
      await expect.poll(async () => (await job(target.jobId)).status).toBe('succeeded')
    }
    expect(await asset(video.assetId)).toMatchObject({ status: 'ready', width: 320, height: 180, durationMs: 1000 })
    expect(await asset(audio.assetId)).toMatchObject({ status: 'ready', width: null, height: null, durationMs: 2000 })
    expect(await asset(note.assetId)).toMatchObject({ status: 'ready', width: null, height: null, durationMs: null })
  })

  it('fails at once on a file that is not media, without following the URLs inside it', async () => {
    const playlist =
      '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXTINF:1.0,\nhttp://127.0.0.1:9/secret.ts\n#EXT-X-ENDLIST\n'
    const disguised = await uploaded({
      type: 'video',
      mime: 'video/mp4',
      filename: 'clip.m3u8',
      bytes: Buffer.from(playlist)
    })
    writeFileSync(join(fixtures, 'broken.png'), 'definitely not a png')
    const broken = await uploaded({
      type: 'image',
      mime: 'image/png',
      filename: 'broken.png',
      bytes: readFileSync(join(fixtures, 'broken.png'))
    })
    await Promise.all([disguised, broken].map(target => publish(created(target))))

    for (const target of [disguised, broken]) {
      await expect.poll(async () => (await job(target.jobId)).status).toBe('failed')
      expect(await job(target.jobId)).toMatchObject({ attempts: 1, error: { code: 'unreadable_media' } })
      await expect.poll(async () => (await asset(target.assetId)).status).toBe('failed')
      // A finished failure is acknowledged (the consumer records it just after the job row is final): no retry is queued and nothing is dead-lettered.
      await expect.poll(async () => (await inbox(target.jobId))?.status).toBe('processed')
      await expect.poll(() => statusesOf(target.jobId)).toEqual(['running', 'failed'])
    }
    expect((await amqp.channel.checkQueue('jobs.media.dlq')).messageCount).toBe(0)
    expect((await amqp.channel.checkQueue('jobs.retry.5000')).messageCount).toBe(0)
  })

  it('returns a job to the queue and schedules a delayed retry when storage cannot be read', async () => {
    // The object is missing, which may be a storage hiccup: worth another attempt.
    const missing = await uploaded({ type: 'image', mime: 'image/png', filename: 'late.png' })
    await publish(created(missing))

    await expect.poll(async () => (await inbox(missing.jobId))?.status).toBe('retrying')
    expect(await job(missing.jobId)).toMatchObject({ status: 'queued', attempts: 1, error: { code: 'ffprobe_failed' } })
    expect((await asset(missing.assetId)).status).toBe('processing')
    // Backoff has jitter around five seconds, so the copy waits in the 5 s or the 10 s delay queue.
    await expect
      .poll(async () => {
        const counts = await Promise.all(
          [5000, 10000].map(async delay => (await amqp.channel.checkQueue(`jobs.retry.${delay}`)).messageCount)
        )
        return counts.reduce((sum: number, count: number) => sum + count, 0)
      })
      .toBe(1)
    await expect.poll(() => statusesOf(missing.jobId)).toEqual(['running', 'queued'])
    // The signed URL must never be stored on the job.
    expect(JSON.stringify((await job(missing.jobId)).error)).not.toContain('X-Amz')

    // The object arrives; the delayed copy comes back to jobs.media by itself and the job completes.
    const bytes = fixture('late.png', ['-f', 'lavfi', '-i', 'testsrc=size=32x16', '-frames:v', '1'])
    const version = await prisma.assetVersion.findUniqueOrThrow({ where: { id: missing.versionId } })
    await storage.send(new PutObjectCommand({ Bucket: bucket, Key: version.storageKey, Body: bytes }))
    await expect
      .poll(async () => (await job(missing.jobId)).status, { timeout: 20_000, interval: 250 })
      .toBe('succeeded')
    expect(await job(missing.jobId)).toMatchObject({ attempts: 2, error: null })
    expect(await asset(missing.assetId)).toMatchObject({ status: 'ready', width: 32, height: 16 })
  }, 30_000)

  it('refuses a message whose organization does not own the job', async () => {
    const target = await uploaded({
      type: 'image',
      mime: 'image/png',
      filename: 'private.png',
      bytes: readFileSync(join(fixtures, 'cover.png'))
    })
    await publish(created(target, otherOrganizationId))

    await expect.poll(async () => (await inbox(target.jobId))?.status).toBe('processed')
    expect(await job(target.jobId)).toMatchObject({ status: 'queued', attempts: 0 })
    expect((await asset(target.assetId)).status).toBe('processing')
    expect(statusesOf(target.jobId)).toEqual([])
  })

  it('re-delivers a queued job whose message was never published', async () => {
    const lost = await uploaded({
      type: 'image',
      mime: 'image/png',
      filename: 'lost.png',
      bytes: readFileSync(join(fixtures, 'cover.png'))
    })
    const fresh = await uploaded({ type: 'doc', mime: 'text/plain', filename: 'fresh.txt' })
    await prisma.$executeRaw`UPDATE "content"."job" SET "updated_at" = NOW() - INTERVAL '10 minutes' WHERE "id" = ${lost.jobId}`

    const scheduler = app.get(JobScheduler)
    const now = new Date()
    // Only the stale job is picked up; a job queued a moment ago is left to its own message.
    expect(await scheduler.sweep(now)).toBe(1)
    expect(await scheduler.sweep(now)).toBe(0)

    await expect.poll(async () => (await job(lost.jobId)).status).toBe('succeeded')
    expect(await asset(lost.assetId)).toMatchObject({ status: 'ready', width: 64, height: 48 })
    expect(await job(fresh.jobId)).toMatchObject({ status: 'queued', attempts: 0 })
  })

  it('@m1.1 P-7.2 runs a failed job again once it is retried, and not before', async () => {
    // What is left when storage stayed unreachable until the job gave up: a failed job, a failed asset, a handled message.
    const target = await uploaded({ type: 'image', mime: 'image/png', filename: 'again.png' })
    await prisma.job.update({
      where: { id: target.jobId },
      data: {
        status: 'failed',
        attempts: 5,
        finishedAt: new Date(),
        error: { code: 'ffprobe_failed', message: 'The file could not be read' }
      }
    })
    await prisma.asset.update({ where: { id: target.assetId }, data: { status: 'failed' } })
    await prisma.inboxMessage.create({
      data: {
        id: randomUUID(),
        consumer: 'worker.jobs.media.v1',
        messageId: target.jobId,
        eventType: ASSET_CREATED_EVENT,
        version: 1,
        status: 'processed',
        attemptCount: 5,
        processedAt: new Date()
      }
    })
    // Storage is back.
    const version = await prisma.assetVersion.findUniqueOrThrow({ where: { id: target.versionId } })
    await storage.send(
      new PutObjectCommand({ Bucket: bucket, Key: version.storageKey, Body: readFileSync(join(fixtures, 'cover.png')) })
    )
    const row = await job(target.jobId)
    const dispatch = () => {
      const message = jobDispatchMessage(row, 'media.extract-metadata', new Date())
      return amqp.publish(PLATFORM_EVENT_EXCHANGE, message.routingKey, message.envelope, message.options)
    }

    // A stray copy of the message changes nothing while the job is failed.
    await dispatch()
    await new Promise(resolve => setTimeout(resolve, 1000))
    expect(await job(target.jobId)).toMatchObject({ status: 'failed', attempts: 5 })
    expect((await asset(target.assetId)).status).toBe('failed')

    // The retry, as engine does it: back in the queue, the handled-message record gone, the job announced again.
    await prisma.$transaction([
      prisma.job.update({
        where: { id: target.jobId },
        data: { status: 'queued', progress: 0, error: Prisma.DbNull, finishedAt: null }
      }),
      prisma.inboxMessage.deleteMany({ where: { messageId: target.jobId } }),
      prisma.asset.update({ where: { id: target.assetId }, data: { status: 'processing' } })
    ])
    await dispatch()

    await expect.poll(async () => (await job(target.jobId)).status, { timeout: 15_000 }).toBe('succeeded')
    expect(await job(target.jobId)).toMatchObject({ attempts: 6, error: null, progress: 100 })
    expect(await asset(target.assetId)).toMatchObject({ status: 'ready', width: 64, height: 48 })
    // Nothing was announced for the stray copy; the retry is announced from its start to its end.
    await expect.poll(() => statusesOf(target.jobId).slice(-1)[0]).toBe('succeeded')
    expect(new Set(statusesOf(target.jobId))).toEqual(new Set(['running', 'succeeded']))
  })

  it('@m1.3 C-1.1 A11 downloads a web image into the library once, and refuses this machine and anything that is not an image', async () => {
    site.image = fixture('harbor.png', ['-f', 'lavfi', '-i', 'testsrc=size=40x30', '-frames:v', '1'])
    const queued = async (path: string, owner = organizationId) => {
      const id = randomUUID()
      await prisma.job.create({
        data: {
          id,
          organizationId: owner,
          userId,
          type: 'ingest.image',
          status: 'queued',
          input: { url: websiteOrigin + path, sourceUrl: 'https://example.com/gallery', sourceTitle: 'Gallery' }
        }
      })
      return id
    }
    const dispatch = async (id: string, actorOrganizationId?: string) => {
      const row = await job(id)
      const message = jobDispatchMessage(
        { ...row, organizationId: actorOrganizationId ?? row.organizationId },
        'ingest.image',
        new Date()
      )
      await amqp.publish(PLATFORM_EVENT_EXCHANGE, message.routingKey, message.envelope, message.options)
    }
    const ingestInbox = (id: string) =>
      prisma.inboxMessage.findUnique({
        where: { consumer_messageId: { consumer: 'worker.jobs.ingest.v1', messageId: id } }
      })

    // The real guard: an address on this machine is never connected to, and the job fails for good.
    site.reachable = false
    const blocked = await queued('/photos/harbor.png')
    await dispatch(blocked)
    await expect.poll(async () => (await job(blocked)).status).toBe('failed')
    expect(await job(blocked)).toMatchObject({ attempts: 1, assetId: null, error: { code: 'fetch_blocked' } })
    expect(site.requests).toEqual([])
    expect(await prisma.asset.count({ where: { id: ingestedIds(blocked).assetId } })).toBe(0)
    await expect.poll(() => statusesOf(blocked)).toEqual(['running', 'failed'])

    // A message from another organization does not run the job.
    site.reachable = true
    const foreign = await queued('/photos/harbor.png')
    await dispatch(foreign, otherOrganizationId)
    await expect.poll(async () => (await ingestInbox(foreign))?.status).toBe('processed')
    expect(await job(foreign)).toMatchObject({ status: 'queued', attempts: 0, assetId: null })
    expect(site.requests).toEqual([])

    // A page instead of an image, and an address that is gone: final failures, nothing kept.
    const page = await queued('/page.html')
    const gone = await queued('/photos/missing.png')
    await Promise.all([dispatch(page), dispatch(gone)])
    await expect.poll(async () => (await job(page)).status).toBe('failed')
    await expect.poll(async () => (await job(gone)).status).toBe('failed')
    expect(await job(page)).toMatchObject({ attempts: 1, assetId: null, error: { code: 'fetch_not_image' } })
    expect(await job(gone)).toMatchObject({ attempts: 1, assetId: null, error: { code: 'fetch_refused' } })
    expect(await prisma.asset.count({ where: { organizationId, source: 'extension' } })).toBe(0)

    // The download: the original is stored, the asset is the member's, and the usual ingest job finishes it.
    site.requests.length = 0
    const wanted = await queued('/photos/harbor.png')
    const { assetId, versionId } = ingestedIds(wanted)
    await dispatch(wanted)
    await expect.poll(async () => (await job(wanted)).status).toBe('succeeded')
    expect(await job(wanted)).toMatchObject({ attempts: 1, assetId, error: null, progress: 100 })
    expect(site.requests).toEqual(['/photos/harbor.png referer=https://example.com/gallery'])
    await expect.poll(async () => (await asset(assetId)).status).toBe('ready')
    expect(await asset(assetId)).toMatchObject({
      organizationId,
      userId,
      type: 'image',
      title: 'harbor',
      source: 'extension',
      sourceUrl: 'https://example.com/gallery',
      sourceTitle: 'Gallery',
      mime: 'image/png',
      sizeBytes: BigInt(site.image.length),
      width: 40,
      height: 30
    })
    const original = await prisma.assetVersion.findUniqueOrThrow({ where: { id: versionId } })
    expect(original).toMatchObject({
      assetId,
      organizationId,
      kind: 'original',
      storageKey: assetStorageKey({ organizationId, assetId, versionId, filename: 'harbor.png' })
    })
    const stored = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: original.storageKey }))
    expect(Buffer.from((await stored.Body?.transformToByteArray()) ?? []).equals(site.image)).toBe(true)
    const followUps = () => prisma.job.findMany({ where: { assetId, type: 'media.extract-metadata' } })
    expect(await followUps()).toHaveLength(1)
    await expect.poll(async () => (await followUps())[0]?.status).toBe('succeeded')

    // A11: the same message again is ignored; and even a second run of the job itself (a retry
    // after it stopped half-way) downloads nothing and creates nothing.
    await dispatch(wanted)
    await expect.poll(async () => (await amqp.channel.checkQueue('jobs.ingest')).messageCount).toBe(0)
    await prisma.$transaction([
      prisma.job.update({ where: { id: wanted }, data: { status: 'queued', finishedAt: null } }),
      prisma.inboxMessage.deleteMany({ where: { messageId: wanted } })
    ])
    await dispatch(wanted)
    await expect.poll(async () => (await job(wanted)).attempts).toBe(2)
    await expect.poll(async () => (await job(wanted)).status).toBe('succeeded')
    expect(site.requests).toHaveLength(1)
    expect(await prisma.asset.count({ where: { organizationId, source: 'extension' } })).toBe(1)
    expect(await prisma.assetVersion.count({ where: { assetId, kind: 'original' } })).toBe(1)
    expect(await followUps()).toHaveLength(1)
    site.reachable = false
  }, 60_000)

  it("@m1.3 C-1.4 A7 A8 A10 A11 downloads a page's video only while its site is switched on, once, for its own organization", async () => {
    videos.file = fixture('talk.mp4', [
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=64x48:rate=10:duration=1',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart'
    ])
    videos.requests.length = 0
    const page = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    const moved = 'https://www.youtube.com/clip/Ugkx-new-layout'
    const flagKeys = ['extension.video-capture', 'extension.video-capture.youtube']
    const switchOn = (keys: string[]) =>
      prisma.$transaction(
        keys.map(key =>
          prisma.featureFlag.upsert({ where: { key }, create: { key, enabled: true }, update: { enabled: true } })
        )
      )
    const queued = async (url: string, extra: Record<string, unknown> = {}) => {
      const id = randomUUID()
      await prisma.job.create({
        data: {
          id,
          organizationId,
          userId,
          type: 'ingest.video',
          status: 'queued',
          input: {
            url,
            site: 'youtube',
            sourceTitle: 'Harbor at dawn - YouTube',
            projectId: null,
            tagIds: [],
            ...extra
          }
        }
      })
      return id
    }
    const dispatch = async (id: string, actorOrganizationId?: string) => {
      const row = await job(id)
      const message = jobDispatchMessage(
        { ...row, organizationId: actorOrganizationId ?? row.organizationId },
        'ingest.video',
        new Date()
      )
      await amqp.publish(PLATFORM_EVENT_EXCHANGE, message.routingKey, message.envelope, message.options)
    }
    const ingestInbox = (id: string) =>
      prisma.inboxMessage.findUnique({
        where: { consumer_messageId: { consumer: 'worker.jobs.ingest.v1', messageId: id } }
      })
    await prisma.featureFlag.deleteMany({ where: { key: { startsWith: 'extension.video-capture' } } })
    await prisma.videoSiteRule.deleteMany({})

    try {
      // A7: as shipped every switch is off. Nothing is downloaded and the job fails for good.
      const off = await queued(page)
      await dispatch(off)
      await expect.poll(async () => (await job(off)).status).toBe('failed')
      expect(await job(off)).toMatchObject({ attempts: 1, assetId: null, error: { code: 'site_not_enabled' } })
      // The switch for all sites alone is not enough.
      await switchOn(flagKeys.slice(0, 1))
      const half = await queued(page)
      await dispatch(half)
      await expect.poll(async () => (await job(half)).status).toBe('failed')
      expect(await job(half)).toMatchObject({ error: { code: 'site_not_enabled' } })
      expect(videos.requests).toEqual([])

      await switchOn(flagKeys)

      // A10: a message from another organization does not run the job.
      const foreign = await queued(page)
      await dispatch(foreign, otherOrganizationId)
      await expect.poll(async () => (await ingestInbox(foreign))?.status).toBe('processed')
      expect(await job(foreign)).toMatchObject({ status: 'queued', attempts: 0, assetId: null })
      expect(videos.requests).toEqual([])

      // A video the site will not give: a final failure, nothing kept.
      videos.refuse = true
      const refused = await queued(page)
      await dispatch(refused)
      await expect.poll(async () => (await job(refused)).status).toBe('failed')
      expect(await job(refused)).toMatchObject({ attempts: 1, assetId: null, error: { code: 'video_unavailable' } })
      expect(await prisma.asset.count({ where: { id: ingestedIds(refused).assetId } })).toBe(0)
      videos.refuse = false
      videos.requests.length = 0

      // The download: the file is stored, the asset is the member's, and the usual ingest job finishes it.
      const tag = await prisma.tag.create({
        data: { id: randomUUID(), organizationId, userId, name: `talks ${randomUUID()}` }
      })
      const theirTag = await prisma.tag.create({
        data: { id: randomUUID(), organizationId: otherOrganizationId, userId, name: `theirs ${randomUUID()}` }
      })
      const wanted = await queued(page, { tagIds: [tag.id, theirTag.id] })
      const { assetId, versionId } = ingestedIds(wanted)
      await dispatch(wanted)
      await expect.poll(async () => (await job(wanted)).status).toBe('succeeded')
      expect(await job(wanted)).toMatchObject({ attempts: 1, assetId, error: null, progress: 100 })
      expect(videos.requests).toEqual([page])
      await expect.poll(async () => (await asset(assetId)).status, { timeout: 20_000 }).toBe('ready')
      expect(await asset(assetId)).toMatchObject({
        organizationId,
        userId,
        type: 'video',
        title: 'Harbor at dawn',
        source: 'extension',
        sourceUrl: page,
        sourceTitle: 'Harbor at dawn - YouTube',
        mime: 'video/mp4',
        sizeBytes: BigInt(videos.file.length),
        width: 64,
        height: 48
      })
      expect((await prisma.assetTag.findMany({ where: { assetId } })).map(row => row.tagId)).toEqual([tag.id])
      const original = await prisma.assetVersion.findUniqueOrThrow({ where: { id: versionId } })
      expect(original).toMatchObject({
        assetId,
        organizationId,
        kind: 'original',
        storageKey: assetStorageKey({ organizationId, assetId, versionId, filename: 'video.mp4' })
      })
      const stored = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: original.storageKey }))
      expect(Buffer.from((await stored.Body?.transformToByteArray()) ?? []).equals(videos.file)).toBe(true)

      // A11: the same message again is ignored, and a second run of the job downloads nothing.
      await dispatch(wanted)
      await expect.poll(async () => (await amqp.channel.checkQueue('jobs.ingest')).messageCount).toBe(0)
      await prisma.$transaction([
        prisma.job.update({ where: { id: wanted }, data: { status: 'queued', finishedAt: null } }),
        prisma.inboxMessage.deleteMany({ where: { messageId: wanted } })
      ])
      await dispatch(wanted)
      await expect.poll(async () => (await job(wanted)).attempts).toBe(2)
      await expect.poll(async () => (await job(wanted)).status).toBe('succeeded')
      expect(videos.requests).toEqual([page])
      expect(await prisma.asset.count({ where: { organizationId, type: 'video', source: 'extension' } })).toBe(1)
      expect(await prisma.job.count({ where: { assetId, type: 'media.extract-metadata' } })).toBe(1)

      // A8: the site moves its videos to a new address. A stored rule follows it, with no new code.
      const before = await queued(moved)
      await dispatch(before)
      await expect.poll(async () => (await job(before)).status).toBe('failed')
      expect(await job(before)).toMatchObject({ error: { code: 'site_not_enabled' } })
      await prisma.videoSiteRule.create({
        data: { site: 'youtube', hosts: ['www.youtube.com'], pages: ['^/clip/[\\w-]+'], player: null }
      })
      const after = await queued(moved)
      await dispatch(after)
      await expect.poll(async () => (await job(after)).status).toBe('succeeded')
      expect(videos.requests).toEqual([page, moved])
      // The old address is no longer a video page by the stored rule.
      const old = await queued(page)
      await dispatch(old)
      await expect.poll(async () => (await job(old)).status).toBe('failed')
      expect(videos.requests).toEqual([page, moved])
    } finally {
      await prisma.featureFlag.deleteMany({ where: { key: { in: flagKeys } } })
      await prisma.videoSiteRule.deleteMany({})
    }
  }, 90_000)

  it('@m1.3 C-1.5 M1.3-A10 files a downloaded image under the chosen project and tags of its own organization only', async () => {
    site.image = fixture('filed.png', ['-f', 'lavfi', '-i', 'testsrc=size=40x30', '-frames:v', '1'])
    site.reachable = true
    const project = await prisma.project.create({
      data: { id: randomUUID(), organizationId, userId, name: `Clips ${randomUUID()}` }
    })
    const tag = await prisma.tag.create({
      data: { id: randomUUID(), organizationId, userId, name: `web ${randomUUID()}` }
    })
    const theirTag = await prisma.tag.create({
      data: { id: randomUUID(), organizationId: otherOrganizationId, userId, name: `theirs ${randomUUID()}` }
    })
    const run = async (input: Record<string, unknown>) => {
      const id = randomUUID()
      await prisma.job.create({
        data: {
          id,
          organizationId,
          userId,
          type: 'ingest.image',
          status: 'queued',
          input: { url: `${websiteOrigin}/photos/harbor.png`, sourceUrl: null, sourceTitle: null, ...input }
        }
      })
      const message = jobDispatchMessage(await job(id), 'ingest.image', new Date())
      await amqp.publish(PLATFORM_EVENT_EXCHANGE, message.routingKey, message.envelope, message.options)
      await expect.poll(async () => (await job(id)).status).toBe('succeeded')
      const { assetId } = ingestedIds(id)
      const tags = await prisma.assetTag.findMany({ where: { assetId } })
      return {
        ...(await asset(assetId)),
        tags: tags.map(row => ({ tagId: row.tagId, organizationId: row.organizationId }))
      }
    }

    // A tag deleted while the job waited and one of another organization are left out; the image is still saved.
    const filed = await run({ projectId: project.id, tagIds: [tag.id, theirTag.id, randomUUID()] })
    expect(filed).toMatchObject({ organizationId, projectId: project.id, tags: [{ tagId: tag.id, organizationId }] })

    await prisma.project.delete({ where: { id: project.id } })
    const unfiled = await run({ projectId: project.id, tagIds: [] })
    expect(unfiled).toMatchObject({ projectId: null, tags: [] })
    site.reachable = false
  }, 60_000)

  it('@m1.3 C-1.3 M1.3-A4 M1.3-A5 M1.3-A11 turns a clipped page into a document with its images embedded, once', async () => {
    site.image = fixture('clip.png', ['-f', 'lavfi', '-i', 'testsrc=size=48x36', '-frames:v', '1'])
    site.reachable = true
    site.requests.length = 0
    const filler = 'The harbor wakes before the town does, and the boats leave one by one. '.repeat(10)
    const images = [1, 2, 3, 4, 5].map(n => `<p><img src="${websiteOrigin}/clip/${n}.png" alt="Photo ${n}"></p>`)
    const snapshot =
      `<!doctype html><html><head><meta charset="utf-8"><meta name="${WEB_CLIP_META_NAME}" content="page">` +
      `<title>Harbor at dawn</title></head><body><nav><a href="/">Site menu</a></nav><article><h1>Harbor at dawn</h1>` +
      `<p>${filler}</p><h2>Morning</h2><ul><li>nets</li><li>crates</li></ul><blockquote><p>Red sky at morning</p></blockquote>` +
      `<pre><code>tide --high</code></pre><table><tr><th>Boat</th></tr><tr><td>Ada</td></tr></table>` +
      `<p>See <a href="https://example.com/tides">the tide table</a>.</p>${images.join('')}` +
      `<p><img src="${websiteOrigin}/clip/missing.png"></p><script>steal()</script><p onclick="steal()">${filler}</p>` +
      `</article></body></html>`
    const bytes = Buffer.from(snapshot)
    const clip = await uploaded({ type: 'doc', mime: 'text/html', filename: 'Harbor at dawn.html', bytes })
    // What the extension's upload carries: where the page was and what it was called.
    await prisma.asset.update({
      where: { id: clip.assetId },
      data: { source: 'extension', sourceUrl: 'https://example.com/harbor', sourceTitle: 'Harbor at dawn | Example' }
    })
    await publish(created(clip))

    const doc = () => prisma.doc.findUnique({ where: { assetId: clip.assetId }, include: { members: true } })
    await expect.poll(async () => (await doc())?.assetId, { timeout: 20_000 }).toBe(clip.assetId)
    const clipJob = await prisma.job.findFirstOrThrow({ where: { assetId: clip.assetId, type: 'ingest.web' } })
    await expect.poll(async () => (await job(clipJob.id)).status).toBe('succeeded')

    // The asset is a document now, named after the page, owned by the person who clipped it.
    expect(await asset(clip.assetId)).toMatchObject({
      organizationId,
      type: 'doc',
      mime: DOC_MIME,
      title: 'Harbor at dawn | Example',
      status: 'ready',
      source: 'extension',
      sourceUrl: 'https://example.com/harbor'
    })
    expect(await doc()).toMatchObject({
      organizationId,
      workspaceRole: 'editor',
      members: [expect.objectContaining({ userId, role: 'owner', organizationId })]
    })

    // A4: structure kept, the five images that could be had are embedded in order, the missing one left out.
    const stored = await app.get(DocContentDao).load(clip.assetId)
    expect(stored?.organizationId).toBe(organizationId)
    const json = docStateToJson(stored?.state ?? new Uint8Array())
    const kinds = (json.content ?? []).map(node => node.type)
    for (const kind of ['heading', 'bulletList', 'blockquote', 'codeBlock', 'table'])
      expect(kinds, kind).toContain(kind)
    const embedded = (json.content ?? []).filter(node => node.type === 'assetEmbed').map(node => node.attrs)
    expect(embedded).toEqual(
      [0, 1, 2, 3, 4].map(index => ({
        assetId: ingestedIds(`${clipJob.id}:image:${index}`).assetId,
        title: `Photo ${index + 1}`
      }))
    )
    const serialized = JSON.stringify(json)
    expect(serialized).toContain('"href":"https://example.com/tides"')
    // A5: nothing executable, and the site's menu is not part of the article.
    for (const forbidden of ['steal', 'onclick', '<script', 'Site menu']) expect(serialized).not.toContain(forbidden)

    // The images are assets of the same organization and person, and go through the usual ingest.
    const imageIds = embedded.map(attrs => String(attrs?.['assetId']))
    await expect
      .poll(async () => prisma.asset.count({ where: { id: { in: imageIds }, status: 'ready' } }), { timeout: 20_000 })
      .toBe(5)
    for (const [index, id] of imageIds.entries()) {
      expect(await asset(id)).toMatchObject({
        organizationId,
        userId,
        type: 'image',
        title: `Photo ${index + 1}`,
        source: 'extension',
        sourceUrl: 'https://example.com/harbor',
        mime: 'image/png',
        width: 48,
        height: 36
      })
    }
    expect(site.requests.filter(request => request.startsWith('/clip/'))).toHaveLength(6)
    expect(site.requests.every(request => request.endsWith('referer=https://example.com/harbor'))).toBe(true)

    // The snapshot is still the asset's original: the source can be downloaded as it was clipped.
    const original = await prisma.assetVersion.findUniqueOrThrow({ where: { id: clip.versionId } })
    expect(original).toMatchObject({ assetId: clip.assetId, kind: 'original', mime: 'text/html' })
    const kept = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: original.storageKey }))
    expect(Buffer.from((await kept.Body?.transformToByteArray()) ?? []).equals(bytes)).toBe(true)

    // The indexer followed: the document has a word count, without anyone opening it.
    await expect.poll(async () => (await doc())?.wordCount ?? 0).toBeGreaterThan(100)

    // A11: the job run again (a repeated or late message) downloads nothing and creates nothing.
    await prisma.$transaction([
      prisma.job.update({ where: { id: clipJob.id }, data: { status: 'queued', finishedAt: null } }),
      prisma.inboxMessage.deleteMany({ where: { messageId: clipJob.id } })
    ])
    const again = jobDispatchMessage(await job(clipJob.id), 'ingest.web', new Date())
    await amqp.publish(PLATFORM_EVENT_EXCHANGE, again.routingKey, again.envelope, again.options)
    await expect.poll(async () => (await job(clipJob.id)).attempts).toBe(2)
    await expect.poll(async () => (await job(clipJob.id)).status).toBe('succeeded')
    expect(site.requests.filter(request => request.startsWith('/clip/'))).toHaveLength(6)
    expect(await prisma.asset.count({ where: { organizationId, sourceUrl: 'https://example.com/harbor' } })).toBe(6)
    expect(await prisma.job.count({ where: { assetId: clip.assetId, type: 'ingest.web' } })).toBe(1)

    // An HTML file uploaded by hand is left a file.
    const plain = await uploaded({ type: 'doc', mime: 'text/html', filename: 'notes.html', bytes })
    await publish(created(plain))
    await expect.poll(async () => (await job(plain.jobId)).status).toBe('succeeded')
    expect(await prisma.job.count({ where: { assetId: plain.assetId, type: 'ingest.web' } })).toBe(0)
    expect(await prisma.doc.count({ where: { assetId: plain.assetId } })).toBe(0)
    site.reachable = false
  }, 90_000)

  it('@m1.1 P-4.5 purges assets trashed more than 30 days ago, rows and stored files, and nothing else', async () => {
    const day = 24 * 60 * 60 * 1000
    const now = new Date()
    const body = Buffer.from('purge me')
    const make = async (deletedAt: Date | null, owner = organizationId) => {
      const target = await uploaded({ type: 'doc', mime: 'text/plain', filename: 'note.txt', bytes: body, owner })
      await prisma.asset.update({ where: { id: target.assetId }, data: { deletedAt, status: 'ready' } })
      const version = await prisma.assetVersion.findUniqueOrThrow({ where: { id: target.versionId } })
      return { id: target.assetId, key: version.storageKey }
    }
    const stored = async (key: string) =>
      storage.send(new HeadObjectCommand({ Bucket: bucket, Key: key })).then(
        () => true,
        () => false
      )

    const expired = await make(new Date(now.getTime() - 31 * day))
    const expiredElsewhere = await make(new Date(now.getTime() - 45 * day), otherOrganizationId)
    const recent = await make(new Date(now.getTime() - 29 * day))
    const live = await make(null)

    const purger = app.get(TrashPurger)
    expect(await purger.purge(now)).toBe(2)
    expect(await prisma.asset.count({ where: { id: { in: [expired.id, expiredElsewhere.id] } } })).toBe(0)
    expect(await prisma.assetVersion.count({ where: { assetId: { in: [expired.id, expiredElsewhere.id] } } })).toBe(0)
    expect(await prisma.job.count({ where: { assetId: { in: [expired.id, expiredElsewhere.id] } } })).toBe(0)
    expect(await stored(expired.key)).toBe(false)
    expect(await stored(expiredElsewhere.key)).toBe(false)
    expect(await prisma.asset.count({ where: { id: { in: [recent.id, live.id] } } })).toBe(2)
    expect(await stored(recent.key)).toBe(true)
    expect(await stored(live.key)).toBe(true)

    // A second sweep finds nothing; moving the clock two days forward makes the recent one due.
    expect(await purger.purge(now)).toBe(0)
    expect(await purger.purge(new Date(now.getTime() + 2 * day))).toBe(1)
    expect(await stored(recent.key)).toBe(false)
    expect(await stored(live.key)).toBe(true)
  })

  it('@m1.1 P-4.2 keeps the search index in step with assets: names, changes, removals, one organization at a time', async () => {
    const indexer = app.get(SearchIndexer)
    const index = app.get<AssetSearchIndex>(ASSET_SEARCH_INDEX)
    const word = `needle${randomUUID().replace(/-/g, '').slice(0, 10)}`
    const find = async (q: string, owner = organizationId) => {
      await index.refresh()
      return index.matchingIds(owner, q)
    }
    const make = async (filename: string, owner = organizationId) =>
      (await uploaded({ type: 'doc', mime: 'text/plain', filename, owner })).assetId

    const project = await prisma.project.create({
      data: { organizationId, userId, name: `Trip ${word}`, sortOrder: 0 }
    })
    const tag = await prisma.tag.create({ data: { organizationId, userId, name: `风景${word}` } })
    const byTitle = await make(`${word}-skyline.final.txt`)
    const byNames = await make('plain.txt')
    const elsewhere = await make(`${word}-skyline.final.txt`, otherOrganizationId)
    await prisma.asset.update({
      where: { id: byNames },
      data: { projectId: project.id, tags: { create: { tagId: tag.id, organizationId, userId } } }
    })

    await indexer.sync(new Date())
    // Title words in any order and unfinished, the file name, the project name and the tag name all find it.
    expect(await find(`final ${word} sky`)).toEqual([byTitle])
    expect(await find(`trip ${word}`)).toEqual([byNames])
    expect(await find(`风景${word}`)).toEqual([byNames])
    expect((await find(word)).sort()).toEqual([byTitle, byNames].sort())
    // The other organization only ever sees its own asset.
    expect(await find(word, otherOrganizationId)).toEqual([elsewhere])

    // A second pass over the same rows changes nothing.
    await indexer.sync(new Date())
    expect((await find(word)).sort()).toEqual([byTitle, byNames].sort())

    // A change is picked up by the next pass through updated_at alone.
    await prisma.asset.update({ where: { id: byTitle }, data: { title: 'renamed entirely' } })
    await indexer.sync(new Date())
    expect(await find(`${word} skyline`)).toEqual([byTitle]) // still found by its file name
    expect(await find('renamed entirely')).toContain(byTitle)

    // An asset that no longer exists leaves the index on the next full pass.
    await prisma.asset.delete({ where: { id: byNames } })
    await indexer.sync(new Date(Date.now() + 10 * 60 * 1000), true)
    expect(await find(`trip ${word}`)).toEqual([])
    expect(await find(word)).toEqual([byTitle])
    expect(await find(word, otherOrganizationId)).toEqual([elsewhere])
  })

  it('@m1.2 P-2.4 M1.2-A7 M1.2-A10 M1.2-A12 follows a saved document: word count, body text in search, detached comments, a repeated message handled once', async () => {
    const contents = app.get(DocContentDao)
    const indexer = app.get(SearchIndexer)
    const index = app.get<AssetSearchIndex>(ASSET_SEARCH_INDEX)
    const word = `beacon${randomUUID().replace(/-/g, '').slice(0, 10)}`
    const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
    const find = async (q: string, owner = organizationId) => {
      await index.refresh()
      return index.matchingIds(owner, q)
    }
    const write = (docId: string, lines: string[], owner = organizationId) =>
      contents.store({
        docId,
        organizationId: owner,
        state: docJsonToState({ type: 'doc', content: lines.map(paragraph) }),
        now: new Date()
      })
    const newDocument = async (owner = organizationId) =>
      (
        await prisma.asset.create({
          data: {
            // Engine names every asset with a UUID; the column default is only a fallback.
            id: randomUUID(),
            organizationId: owner,
            userId,
            type: 'doc',
            title: 'Untitled',
            status: 'ready',
            mime: DOC_MIME,
            sizeBytes: 0n,
            doc: { create: { organizationId: owner } }
          }
        })
      ).id
    const changed = (docId: string, actorOrganizationId = organizationId): EventEnvelopeV1<DocChangedPayload> => ({
      id: randomUUID(),
      type: DOC_CHANGED_EVENT,
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId: randomUUID(),
      actor: { userId, organizationId: actorOrganizationId },
      payload: { docId }
    })
    const send = (envelope: EventEnvelopeV1<DocChangedPayload>) =>
      amqp.publish(PLATFORM_EVENT_EXCHANGE, DOC_CHANGED_EVENT, envelope, { persistent: true, messageId: envelope.id })
    const handled = (id: string) =>
      prisma.inboxMessage.findUnique({
        where: { consumer_messageId: { consumer: 'worker.jobs.index.v1', messageId: id } }
      })
    const wordCount = async (docId: string) =>
      (await prisma.doc.findUniqueOrThrow({ where: { assetId: docId } })).wordCount

    const docId = await newDocument()
    const elsewhere = await newDocument(otherOrganizationId)
    await write(docId, [`The ${word} keeper wrote every night`, '灯塔守夜人'])
    await write(elsewhere, [`Another ${word} story`], otherOrganizationId)

    const first = changed(docId)
    await send(first)
    await expect.poll(async () => (await handled(first.id))?.status).toBe('processed')
    expect(await wordCount(docId)).toBe(11)
    const afterFirst = (await asset(docId)).updatedAt

    // The same message delivered again is recognised by its id and not run a second time.
    await send(first)
    const marker = changed(elsewhere, otherOrganizationId)
    await send(marker)
    await expect.poll(async () => (await handled(marker.id))?.status).toBe('processed')
    expect(await handled(first.id)).toMatchObject({ status: 'processed', attemptCount: 1 })
    expect((await asset(docId)).updatedAt).toEqual(afterFirst)

    // A new message for text that did not change leaves the count and the asset as they are.
    const again = changed(docId)
    await send(again)
    await expect.poll(async () => (await handled(again.id))?.status).toBe('processed')
    expect(await wordCount(docId)).toBe(11)
    expect((await asset(docId)).updatedAt).toEqual(afterFirst)

    // A sentence from the body finds the document, in its own organization only.
    await indexer.sync(new Date())
    expect(await find(`${word} keeper wrote`)).toEqual([docId])
    expect(await find('守夜人')).toContain(docId)
    expect(await find(word, otherOrganizationId)).toEqual([elsewhere])

    // A message naming another organization's document changes nothing there.
    await write(elsewhere, [`Another ${word} story`, 'with more words now'], otherOrganizationId)
    const forged = changed(elsewhere)
    await send(forged)
    await expect.poll(async () => (await handled(forged.id))?.status).toBe('processed')
    expect(await wordCount(elsewhere)).toBe(3)

    // An edit is picked up by the next message and the next indexing pass.
    await write(docId, ['Rewritten from scratch'])
    const edit = changed(docId)
    await send(edit)
    await expect.poll(async () => (await handled(edit.id))?.status).toBe('processed')
    expect(await wordCount(docId)).toBe(3)
    await indexer.sync(new Date())
    expect(await find(`${word} keeper`)).toEqual([])
    expect(await find('rewritten scratch')).toContain(docId)

    // M1.2-A10: a comment thread whose marked text was deleted is recorded as detached, and
    // attached again when the text comes back. A thread of another organization is left alone.
    const thread = (docIdOfThread: string, owner: string) =>
      prisma.docCommentThread.create({
        data: { id: randomUUID(), docId: docIdOfThread, organizationId: owner, authorId: userId, quote: 'Rewritten' }
      })
    const kept = await thread(docId, organizationId)
    const lost = await thread(docId, organizationId)
    const foreign = await thread(elsewhere, otherOrganizationId)
    const marked = (text: string, threadId: string) => ({
      type: 'paragraph',
      content: [{ type: 'text', text, marks: [{ type: 'comment', attrs: { threadId } }] }]
    })
    const writeMarked = (threadIds: string[]) =>
      contents.store({
        docId,
        organizationId,
        state: docJsonToState({
          type: 'doc',
          content: [paragraph('Rewritten from scratch'), ...threadIds.map(id => marked('with a note', id))]
        }),
        now: new Date()
      })
    const detached = async (id: string) =>
      (await prisma.docCommentThread.findUniqueOrThrow({ where: { id } })).detachedAt !== null

    await writeMarked([kept.id])
    const cut = changed(docId)
    await send(cut)
    await expect.poll(async () => (await handled(cut.id))?.status).toBe('processed')
    expect([await detached(kept.id), await detached(lost.id), await detached(foreign.id)]).toEqual([false, true, false])

    await writeMarked([kept.id, lost.id])
    const undone = changed(docId)
    await send(undone)
    await expect.poll(async () => (await handled(undone.id))?.status).toBe('processed')
    expect([await detached(kept.id), await detached(lost.id)]).toEqual([false, false])
  })

  it('@m1.1 draws a WebP thumbnail for pictures and video and a waveform for audio, stored as a rendition', async () => {
    const picture = await uploaded({
      type: 'image',
      mime: 'image/png',
      filename: 'wide.png',
      bytes: fixture('wide.png', ['-f', 'lavfi', '-i', 'testsrc=size=1600x900', '-frames:v', '1'])
    })
    const small = await uploaded({
      type: 'image',
      mime: 'image/png',
      filename: 'small.png',
      bytes: fixture('small.png', ['-f', 'lavfi', '-i', 'testsrc=size=120x80', '-frames:v', '1'])
    })
    const clip = await uploaded({
      type: 'video',
      mime: 'video/mp4',
      filename: 'clip.mp4',
      bytes: fixture('clip.mp4', [
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=1280x720:rate=10',
        '-t',
        '2',
        '-pix_fmt',
        'yuv420p'
      ])
    })
    const voice = await uploaded({
      type: 'audio',
      mime: 'audio/wav',
      filename: 'tone.wav',
      bytes: fixture('tone.wav', ['-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '1'])
    })
    const note = await uploaded({ type: 'doc', mime: 'text/plain', filename: 'plain.txt' })
    const targets = [picture, small, clip, voice, note]
    await Promise.all(targets.map(target => publish(created(target))))
    for (const target of targets) {
      await expect.poll(async () => (await job(target.jobId)).status, { timeout: 20_000 }).toBe('succeeded')
    }

    const thumbnailOf = async (target: { assetId: string; jobId: string }) => {
      const renditions = await prisma.assetVersion.findMany({
        where: { assetId: target.assetId, kind: 'rendition', params: { path: ['role'], equals: 'thumbnail' } }
      })
      expect(renditions).toHaveLength(1)
      const [rendition] = renditions
      expect(rendition).toMatchObject({
        organizationId,
        userId,
        mime: 'image/webp',
        params: { role: 'thumbnail' },
        createdByJobId: target.jobId
      })
      expect(rendition.storageKey).toMatch(/\/thumbnail\.webp$/)
      const object = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: rendition.storageKey }))
      expect(object.ContentType).toBe('image/webp')
      if (!object.Body) throw new Error('thumbnail object has no body')
      const bytes = Buffer.from(await object.Body.transformToByteArray())
      expect(Number(rendition.sizeBytes)).toBe(bytes.length)
      const path = join(fixtures, `${target.assetId}.webp`)
      writeFileSync(path, bytes)
      const probed = execFileSync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,width,height',
        '-of',
        'csv=p=0',
        path
      ])
      return probed.toString().trim()
    }
    // Scaled down to at most 640 px on the long edge, never up.
    expect(await thumbnailOf(picture)).toBe('webp,640,360')
    expect(await thumbnailOf(small)).toBe('webp,120,80')
    expect(await thumbnailOf(clip)).toBe('webp,640,360')
    expect(await thumbnailOf(voice)).toBe('webp,640,160')
    expect(await prisma.assetVersion.count({ where: { assetId: note.assetId, kind: 'rendition' } })).toBe(0)
  }, 40_000)

  it('@m1.1 P-3.2 makes a preview every browser can play and seek, in a job of its own, exactly once', async () => {
    const sound = ['-f', 'lavfi', '-i', 'sine=frequency=440']
    const encoded = ['-t', '2', '-c:v', 'mpeg4', '-c:a', 'pcm_s16le']
    // MPEG-4 Part 2 in Matroska: nothing a browser plays.
    const wide = await uploaded({
      type: 'video',
      mime: 'video/x-matroska',
      filename: 'wide.mkv',
      bytes: fixture('wide.mkv', ['-f', 'lavfi', '-i', 'testsrc=size=1920x1080:rate=10', ...sound, ...encoded])
    })
    const tall = await uploaded({
      type: 'video',
      mime: 'video/x-matroska',
      filename: 'tall.mkv',
      bytes: fixture('tall.mkv', ['-f', 'lavfi', '-i', 'testsrc=size=1080x1920:rate=10', ...sound, ...encoded])
    })
    const little = await uploaded({
      type: 'video',
      mime: 'video/x-matroska',
      filename: 'little.mkv',
      bytes: fixture('little.mkv', ['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10', '-t', '1', '-c:v', 'mpeg4'])
    })
    const aiff = await uploaded({
      type: 'audio',
      mime: 'audio/aiff',
      filename: 'tone.aiff',
      bytes: fixture('tone.aiff', ['-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '1'])
    })
    const wav = await uploaded({
      type: 'audio',
      mime: 'audio/wav',
      filename: 'plain.wav',
      bytes: fixture('plain.wav', ['-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '1'])
    })
    const targets = [wide, tall, little, aiff, wav]
    await Promise.all(targets.map(target => publish(created(target))))
    for (const target of targets) {
      await expect.poll(async () => (await job(target.jobId)).status, { timeout: 20_000 }).toBe('succeeded')
      // The asset is usable as soon as ingest is done; the preview follows on its own.
      expect((await asset(target.assetId)).status).toBe('ready')
    }

    const previewJobs = (assetId: string) => prisma.job.findMany({ where: { assetId, type: 'media.make-preview' } })
    const previewOf = async (target: { assetId: string }, filename: string, streams: string) => {
      await expect
        .poll(async () => (await previewJobs(target.assetId)).map(row => row.status), { timeout: 60_000 })
        .toEqual(['succeeded'])
      const [previewJob] = await previewJobs(target.assetId)
      expect(previewJob).toMatchObject({ organizationId, userId, progress: 100, attempts: 1 })
      const renditions = await prisma.assetVersion.findMany({
        where: { assetId: target.assetId, kind: 'rendition', params: { path: ['role'], equals: 'preview' } }
      })
      expect(renditions).toHaveLength(1)
      const [rendition] = renditions
      expect(rendition).toMatchObject({ organizationId, userId, createdByJobId: previewJob.id })
      expect(rendition.storageKey.endsWith(`/${filename}`)).toBe(true)
      const object = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: rendition.storageKey }))
      expect(object.ContentType).toBe(rendition.mime)
      if (!object.Body) throw new Error('preview object has no body')
      const bytes = Buffer.from(await object.Body.transformToByteArray())
      expect(Number(rendition.sizeBytes)).toBe(bytes.length)
      // Fast start: the index comes before the media, so playback and seeking need no full download.
      expect(bytes.indexOf('moov')).toBeGreaterThan(0)
      expect(bytes.indexOf('moov')).toBeLessThan(bytes.indexOf('mdat'))
      const path = join(fixtures, `${target.assetId}-${filename}`)
      writeFileSync(path, bytes)
      const probed = execFileSync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name,width,height',
        '-of',
        'csv=p=0',
        path
      ])
      expect(probed.toString().trim().split(/\s+/).join(' ')).toBe(streams)
      return { previewJob, rendition }
    }
    // Landscape fits 1280×720, portrait 720×1280, and a small clip is not blown up.
    const { previewJob, rendition } = await previewOf(wide, 'preview.mp4', 'h264,1280,720 aac')
    expect(rendition.mime).toBe('video/mp4')
    await previewOf(tall, 'preview.mp4', 'h264,720,1280 aac')
    await previewOf(little, 'preview.mp4', 'h264,320,180')
    expect((await previewOf(aiff, 'preview.m4a', 'aac')).rendition.mime).toBe('audio/mp4')
    // WAV plays everywhere: no job and no rendition.
    expect(await previewJobs(wav.assetId)).toEqual([])
    expect(statusesOf(previewJob.id)).toEqual(expect.arrayContaining(['running', 'succeeded']))

    // Ingest delivered again, or the preview message delivered again, changes nothing.
    await prisma.inboxMessage.deleteMany({ where: { messageId: wide.jobId } })
    await prisma.job.update({ where: { id: wide.jobId }, data: { status: 'queued' } })
    await publish(created(wide))
    await expect.poll(async () => (await job(wide.jobId)).attempts, { timeout: 20_000 }).toBe(2)
    await expect.poll(async () => (await job(wide.jobId)).status, { timeout: 20_000 }).toBe('succeeded')
    await amqp.publish(
      PLATFORM_EVENT_EXCHANGE,
      'jobs.media',
      { ...created(wide), id: previewJob.id, type: 'job.dispatch', payload: { jobId: previewJob.id } },
      { persistent: true, messageId: previewJob.id }
    )
    await expect.poll(async () => (await amqp.channel.checkQueue('jobs.media')).messageCount).toBe(0)
    expect(await previewJobs(wide.assetId)).toHaveLength(1)
    expect((await job(previewJob.id)).attempts).toBe(1)
    expect(
      await prisma.assetVersion.count({
        where: { assetId: wide.assetId, kind: 'rendition', params: { path: ['role'], equals: 'preview' } }
      })
    ).toBe(1)

    // A message from another organization cannot make this organization's preview run.
    const mine = await uploaded({ type: 'video', mime: 'video/x-matroska', filename: 'mine.mkv' })
    const foreignJob = randomUUID()
    await prisma.job.create({
      data: { id: foreignJob, organizationId, userId, assetId: mine.assetId, type: 'media.make-preview' }
    })
    await amqp.publish(
      PLATFORM_EVENT_EXCHANGE,
      'jobs.media',
      {
        ...created(mine, otherOrganizationId),
        id: foreignJob,
        type: 'job.dispatch',
        payload: { jobId: foreignJob }
      },
      { persistent: true, messageId: foreignJob }
    )
    await expect.poll(async () => inbox(foreignJob)).not.toBeNull()
    expect(await job(foreignJob)).toMatchObject({ status: 'queued', attempts: 0 })
  }, 120_000)

  it('@m1.1 C-2.5 fingerprints every original and points a repeated upload at the first one', async () => {
    const bytes = fixture('twin.png', ['-f', 'lavfi', '-i', 'testsrc=size=48x48', '-frames:v', '1'])
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const finish = async (target: { jobId: string }) => {
      await publish(created(target as never))
      await expect.poll(async () => (await job(target.jobId)).status, { timeout: 20_000 }).toBe('succeeded')
    }
    const first = await uploaded({ type: 'image', mime: 'image/png', filename: 'twin.png', bytes })
    await finish(first)
    expect(await asset(first.assetId)).toMatchObject({ contentHash: sha256, duplicateOfId: null })

    // The same bytes under another name are a duplicate of the first upload.
    const second = await uploaded({ type: 'image', mime: 'image/png', filename: 'twin-copy.png', bytes })
    await finish(second)
    expect(await asset(second.assetId)).toMatchObject({
      contentHash: sha256,
      duplicateOfId: first.assetId,
      status: 'ready'
    })

    // Another organization holding the same file is none of this organization's business.
    const foreign = await uploaded({
      type: 'image',
      mime: 'image/png',
      filename: 'twin.png',
      bytes,
      owner: otherOrganizationId
    })
    await publish(created(foreign, otherOrganizationId))
    await expect.poll(async () => (await job(foreign.jobId)).status, { timeout: 20_000 }).toBe('succeeded')
    expect(await asset(foreign.assetId)).toMatchObject({ contentHash: sha256, duplicateOfId: null })

    // Once both earlier copies are in the trash, a new upload is not a duplicate of anything.
    await prisma.asset.updateMany({
      where: { id: { in: [first.assetId, second.assetId] } },
      data: { deletedAt: new Date() }
    })
    const third = await uploaded({ type: 'image', mime: 'image/png', filename: 'twin-again.png', bytes })
    await finish(third)
    expect(await asset(third.assetId)).toMatchObject({ contentHash: sha256, duplicateOfId: null })
  }, 40_000)

  it('@m1.4 D5 A10 tells the owner once that a job they left running ended, on their phones and in their organization only', async () => {
    const token = `ExponentPushToken[${randomUUID()}]`
    await prisma.pushDevice.create({ data: { id: randomUUID(), userId, token, platform: 'ios', locale: 'zh-Hans-CN' } })
    const notifyInbox = (id: string) =>
      prisma.inboxMessage.findUnique({
        where: { consumer_messageId: { consumer: 'worker.jobs.notify.v1', messageId: id } }
      })
    const notificationsOf = (jobId: string) => prisma.notification.findMany({ where: { jobId } })
    const mine = () => pushes.filter(push => push.to === token)
    await prisma.featureFlag.deleteMany({ where: { key: { startsWith: 'extension.video-capture' } } })

    try {
      // A video job from a site that is switched off fails for good; the worker itself announces the ending.
      const jobId = randomUUID()
      await prisma.job.create({
        data: {
          id: jobId,
          organizationId,
          userId,
          type: 'ingest.video',
          status: 'queued',
          input: {
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            site: 'youtube',
            sourceTitle: 'Harbor at dawn - YouTube',
            projectId: null,
            tagIds: []
          }
        }
      })
      const message = jobDispatchMessage({ id: jobId, userId, organizationId }, 'ingest.video', new Date())
      await amqp.publish(PLATFORM_EVENT_EXCHANGE, message.routingKey, message.envelope, message.options)

      await expect.poll(async () => (await notificationsOf(jobId)).length).toBe(1)
      await expect.poll(async () => (await notificationsOf(jobId))[0]?.pushedAt ?? null).not.toBeNull()
      const [notification] = await notificationsOf(jobId)
      expect(notification).toMatchObject({
        organizationId,
        userId,
        kind: 'job.failed',
        jobType: 'ingest.video',
        assetId: null,
        title: 'Harbor at dawn - YouTube',
        errorCode: 'site_not_enabled',
        readAt: null
      })
      expect(mine()).toEqual([
        {
          to: token,
          title: '视频保存失败',
          body: 'Harbor at dawn - YouTube',
          data: { notificationId: notification?.id, kind: 'job.failed', jobId, organizationId }
        }
      ])

      // A10: the same message again, and the same ending under another message id: still one of each.
      const finished = await job(jobId)
      const envelope = jobFinishedEnvelope(finished, randomUUID(), new Date())
      if (!envelope) throw new Error('A failed video job should be announced')
      const send = (value: typeof envelope) =>
        amqp.publish(PLATFORM_EVENT_EXCHANGE, JOB_FINISHED_EVENT, value, { persistent: true, messageId: value.id })
      await expect.poll(async () => (await notifyInbox(envelope.id))?.status).toBe('processed')
      await send(envelope)
      const again = { ...envelope, id: `${envelope.id}:again` }
      await send(again)
      await expect.poll(async () => (await notifyInbox(again.id))?.status).toBe('processed')
      expect(await notificationsOf(jobId)).toHaveLength(1)
      expect(mine()).toHaveLength(1)

      // A message that names another organization finds no job there and tells nobody.
      const foreign = {
        ...envelope,
        id: `${envelope.id}:foreign`,
        actor: { userId, organizationId: otherOrganizationId }
      }
      await send(foreign)
      await expect.poll(async () => (await notifyInbox(foreign.id))?.status).toBe('processed')
      expect(await prisma.notification.count({ where: { organizationId: otherOrganizationId } })).toBe(0)
      expect(mine()).toHaveLength(1)

      // A job nobody is waiting for ends without a notification.
      const quiet = await uploaded({ type: 'doc', mime: 'text/plain', filename: 'quiet.txt' })
      await publish(created(quiet))
      await expect.poll(async () => (await job(quiet.jobId)).status).toBe('succeeded')
      expect(await notificationsOf(quiet.jobId)).toHaveLength(0)
      expect((await amqp.channel.checkQueue('jobs.notify.dlq')).messageCount).toBe(0)
    } finally {
      await prisma.pushDevice.deleteMany({ where: { token } })
    }
  })
})
