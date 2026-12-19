import { randomBytes, randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'

import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3'
import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import {
  ASSET_CREATED_EVENT,
  ASSET_SOURCE_TITLE_MAX_LENGTH,
  assetBatchResSchema,
  assetDetailSchema,
  assetSchema,
  completeUploadResSchema,
  DEFAULT_VIDEO_SITE_RULES,
  ingestImageResSchema,
  ingestUrlResSchema,
  ingestVideoResSchema,
  jobSchema,
  listAssetsResSchema,
  listJobsResSchema,
  listNotificationsResSchema,
  listProjectsResSchema,
  listSavedViewsResSchema,
  listTagsResSchema,
  listVideoSitesResSchema,
  markNotificationsReadResSchema,
  projectSchema,
  pushDeviceResSchema,
  savedViewSchema,
  signUploadPartsResSchema,
  tagSchema,
  UPLOAD_DEFAULT_PART_SIZE,
  uploadSessionSchema,
  uploadStatusResSchema,
  usageSchema
} from '@libs/asset-contract'
import { prisma } from '@libs/pg-dao'
import { PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'
import { assetSearchIndexFromEnvironment } from '@libs/server-elasticsearch'
import { createIdentity, createOrganization, responseCookie } from '@libs/testing-server'

import { createEngineApplication } from '~/application'
import { VIDEO_SITE_CACHE_MS } from '~/application/queries/platform/get-video-sites.query'

describe('Content upload pipeline over production HTTP, PostgreSQL, Redis, RabbitMQ and S3-compatible storage', () => {
  let app: NestExpressApplication
  let baseURL: string
  let storage: S3Client
  const bucket = process.env['STORAGE_BUCKET'] as string
  const eventQueue = `test.asset-created.${randomUUID()}`

  let owner: { id: string; cookie: string }
  let member: { id: string; cookie: string }
  let stranger: { id: string; cookie: string }
  let admin: { id: string; cookie: string }
  let orgId: string
  let otherOrgId: string

  const route = (path: string, organizationId = orgId) =>
    `/api/v1/organizations/${encodeURIComponent(organizationId)}${path}`

  async function request(path: string, method = 'GET', body?: unknown, session = owner?.cookie ?? '') {
    return fetch(baseURL + path, {
      method,
      headers: { cookie: session, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  }
  async function data<TSchema extends z.ZodTypeAny>(response: Response, schema: TSchema, status = 200) {
    const text = await response.text()
    expect(response.status, text).toBe(status)
    const body = z.object({ code: z.literal(0), data: z.unknown() }).parse(JSON.parse(text))
    return schema.parse(body.data) as z.infer<TSchema>
  }
  async function signIn(role = 'user') {
    const identity = await createIdentity(role)
    const response = await request(
      '/api/auth/sign-in/email',
      'POST',
      { email: identity.email, password: identity.password },
      ''
    )
    return { id: identity.id, cookie: responseCookie(response) }
  }
  async function putPart(url: string, bytes: Buffer) {
    // Exactly what a browser does: a bare PUT of the bytes to the presigned URL, no SDK and no credentials.
    const response = await fetch(url, { method: 'PUT', body: new Uint8Array(bytes) })
    expect(response.status, await response.text()).toBe(200)
    const etag = response.headers.get('etag')
    if (!etag) throw new Error('Object storage did not return an ETag')
    return etag
  }
  async function nextEvent() {
    const channel = app.get(AmqpConnection).channel
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const message = await channel.get(eventQueue, { noAck: true })
      if (message) return JSON.parse(message.content.toString())
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    return null
  }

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

    app = await createEngineApplication()
    await app.listen(0, '127.0.0.1')
    baseURL = await app.getUrl()

    owner = await signIn()
    member = await signIn()
    stranger = await signIn()
    admin = await signIn('admin')
    orgId = (await createOrganization(owner.id)).id
    otherOrgId = (await createOrganization(stranger.id)).id
    await prisma.member.create({
      data: { id: randomUUID(), userId: member.id, organizationId: orgId, role: 'member', createdAt: new Date() }
    })

    const channel = app.get(AmqpConnection).channel
    await channel.assertQueue(eventQueue, { exclusive: true, autoDelete: true })
    await channel.bindQueue(eventQueue, PLATFORM_EVENT_EXCHANGE, ASSET_CREATED_EVENT)
    // Where a media worker listens for jobs it is told to run directly, such as a retry.
    await channel.bindQueue(eventQueue, PLATFORM_EVENT_EXCHANGE, 'jobs.media')
  })

  afterAll(async () => {
    await app?.close()
    await prisma.$disconnect()
    storage?.destroy()
  })

  it('requires a session and membership, and rejects malformed or spoofed input', async () => {
    const upload = { filename: 'a.png', mime: 'image/png', sizeBytes: 10 }
    for (const path of ['/uploads', '/assets', '/jobs', '/projects', '/tags']) {
      const method = path === '/uploads' ? 'POST' : 'GET'
      expect((await request(route(path), method, method === 'POST' ? upload : undefined, '')).status).toBe(401)
      // Neither another organization's member nor a platform admin gets in through the path.
      for (const session of [stranger.cookie, admin.cookie]) {
        expect((await request(route(path), method, method === 'POST' ? upload : undefined, session)).status).toBe(403)
      }
    }
    for (const body of [
      {},
      { ...upload, sizeBytes: 0 },
      { ...upload, sizeBytes: 6 * 1024 ** 3 },
      { ...upload, mime: 'application/zip' },
      { ...upload, filename: '' },
      { ...upload, organizationId: otherOrgId },
      { ...upload, userId: stranger.id },
      { ...upload, storageKey: 'org/x/asset/y/z/a.png' },
      { ...upload, projectId: 'not-a-uuid' },
      { ...upload, projectId: randomUUID() },
      { ...upload, tagIds: [randomUUID()] }
    ]) {
      expect((await request(route('/uploads'), 'POST', body)).status, JSON.stringify(body)).toBe(400)
    }
    for (const query of ['limit=0', 'limit=101', 'type=archive', 'organizationId=forged', 'projectId=nope']) {
      expect((await request(route('/assets?' + query))).status, query).toBe(400)
    }
    for (const path of ['/assets/not-a-uuid', '/jobs/not-a-uuid', '/uploads/not-a-uuid']) {
      expect((await request(route(path))).status).toBe(400)
    }
    for (const path of ['/assets/', '/jobs/', '/uploads/']) {
      expect((await request(route(path + randomUUID()))).status).toBe(404)
    }
    expect(await prisma.asset.count({ where: { organizationId: orgId } })).toBe(0)
  })

  it('uploads in parts straight to storage, resumes, completes once and creates asset, version, job and event', async () => {
    const bytes = randomBytes(UPLOAD_DEFAULT_PART_SIZE + 1024)
    const project = await data(
      await request(route('/projects'), 'POST', { name: ' Spring launch ', color: '#56673a' }),
      projectSchema,
      201
    )
    const tag = await data(await request(route('/tags'), 'POST', { name: 'b-roll' }), tagSchema, 201)

    const session = await data(
      await request(route('/uploads'), 'POST', {
        filename: '../../Launch teaser.mp4',
        mime: 'video/mp4',
        sizeBytes: bytes.length,
        projectId: project.id,
        tagIds: [tag.id],
        // Collected by the browser extension: the page it came from travels with the upload.
        source: 'extension',
        sourceUrl: 'https://blog.example.test/launch?ref=home',
        sourceTitle: `  Launch day ${'x'.repeat(400)}`
      }),
      uploadSessionSchema,
      201
    )
    expect(session).toMatchObject({ partSize: UPLOAD_DEFAULT_PART_SIZE, partCount: 2 })
    // Nothing exists in the library until the bytes are verified.
    expect(await prisma.asset.count({ where: { organizationId: orgId } })).toBe(0)

    const uploadRoute = route('/uploads/' + session.uploadId)
    // The session belongs to its uploader: other members and other organizations cannot see or finish it.
    expect((await request(uploadRoute, 'GET', undefined, member.cookie)).status).toBe(404)
    expect((await request(uploadRoute + '/parts', 'POST', { partNumbers: [1] }, member.cookie)).status).toBe(404)
    expect(
      (await request(route('/uploads/' + session.uploadId, otherOrgId), 'GET', undefined, stranger.cookie)).status
    ).toBe(404)
    expect((await request(uploadRoute + '/parts', 'POST', { partNumbers: [3] })).status).toBe(400)
    expect((await request(uploadRoute + '/parts', 'POST', { partNumbers: [1], uploadId: 'x' })).status).toBe(400)

    const first = await data(
      await request(uploadRoute + '/parts', 'POST', { partNumbers: [1] }),
      signUploadPartsResSchema
    )
    const etag1 = await putPart(first.parts[0].url, bytes.subarray(0, UPLOAD_DEFAULT_PART_SIZE))

    // Completing early is refused and leaves nothing behind.
    const early = await request(uploadRoute + '/complete', 'POST', { parts: [{ partNumber: 1, etag: etag1 }] })
    expect(early.status).toBe(409)
    expect(await prisma.asset.count({ where: { organizationId: orgId } })).toBe(0)

    // Resume after an interruption: the server reports what storage already holds.
    const status = await data(await request(uploadRoute), uploadStatusResSchema)
    expect(status.uploadedParts).toEqual([
      { partNumber: 1, etag: etag1.replace(/"/g, ''), sizeBytes: UPLOAD_DEFAULT_PART_SIZE }
    ])
    const second = await data(
      await request(uploadRoute + '/parts', 'POST', { partNumbers: [2] }),
      signUploadPartsResSchema
    )
    const etag2 = await putPart(second.parts[0].url, bytes.subarray(UPLOAD_DEFAULT_PART_SIZE))

    const forged = await request(uploadRoute + '/complete', 'POST', {
      parts: [
        { partNumber: 1, etag: etag1 },
        { partNumber: 2, etag: '"0000"' }
      ]
    })
    expect(forged.status).toBe(409)

    const parts = [
      { partNumber: 1, etag: etag1 },
      { partNumber: 2, etag: etag2 }
    ]
    // The gateway's request id rides along so the job can be traced back to this call.
    const requestId = `e2e-${randomUUID()}`
    const completion = await fetch(baseURL + uploadRoute + '/complete', {
      method: 'POST',
      headers: { cookie: owner.cookie, 'Content-Type': 'application/json', 'x-request-id': requestId },
      body: JSON.stringify({ parts })
    })
    expect(completion.headers.get('x-request-id')).toBe(requestId)
    const done = await data(completion, completeUploadResSchema)
    expect(done.asset).toMatchObject({
      id: session.assetId,
      type: 'video',
      title: 'Launch teaser',
      status: 'processing',
      source: 'extension',
      sourceUrl: 'https://blog.example.test/launch?ref=home',
      // Trimmed and cut to the limit rather than refused.
      sourceTitle: `Launch day ${'x'.repeat(ASSET_SOURCE_TITLE_MAX_LENGTH - 11)}`,
      mime: 'video/mp4',
      sizeBytes: bytes.length,
      projectId: project.id,
      tagIds: [tag.id],
      createdBy: owner.id
    })

    // One asset row, one original version and one queued job, all in the uploader's organization.
    const row = await prisma.asset.findUniqueOrThrow({ where: { id: done.asset.id }, include: { versions: true } })
    expect(row).toMatchObject({ organizationId: orgId, userId: owner.id })
    expect(row.versions).toHaveLength(1)
    expect(row.versions[0]).toMatchObject({ kind: 'original', organizationId: orgId, mime: 'video/mp4' })
    expect(row.versions[0].storageKey).toBe(
      `org/${orgId}/asset/${done.asset.id}/${row.versions[0].id}/Launch teaser.mp4`
    )
    const jobRow = await prisma.job.findUniqueOrThrow({ where: { id: done.jobId } })
    expect(jobRow).toMatchObject({
      organizationId: orgId,
      userId: owner.id,
      type: 'media.extract-metadata',
      status: 'queued',
      assetId: done.asset.id
    })

    // The stored object is byte-identical to what was sent.
    const object = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: row.versions[0].storageKey }))
    if (!object.Body) throw new Error('Stored object has no body')
    expect(Buffer.from(await object.Body.transformToByteArray()).equals(bytes)).toBe(true)

    // asset.created is published exactly once, in the platform envelope, carrying references only.
    const event = await nextEvent()
    expect(event).toMatchObject({
      id: done.jobId,
      type: ASSET_CREATED_EVENT,
      version: 1,
      correlationId: requestId,
      actor: { userId: owner.id, organizationId: orgId },
      payload: {
        assetId: done.asset.id,
        versionId: row.versions[0].id,
        jobId: done.jobId,
        type: 'video',
        source: 'extension',
        projectId: project.id
      }
    })

    // A retried completion returns the same asset and creates nothing new.
    const again = await data(await request(uploadRoute + '/complete', 'POST', { parts }), completeUploadResSchema)
    expect(again).toEqual(done)
    expect(await prisma.asset.count({ where: { organizationId: orgId } })).toBe(1)
    expect(await prisma.job.count({ where: { organizationId: orgId } })).toBe(1)
    expect((await request(uploadRoute + '/parts', 'POST', { partNumbers: [1] })).status).toBe(409)
    expect(await app.get(AmqpConnection).channel.get(eventQueue, { noAck: true })).toBe(false)

    // Any member reads the library; responses never expose storage keys or tenant columns.
    const detail = await data(
      await request(route('/assets/' + done.asset.id), 'GET', undefined, member.cookie),
      assetDetailSchema
    )
    expect(detail.versions).toHaveLength(1)
    expect(JSON.stringify(detail)).not.toContain('storageKey')
    expect(JSON.stringify(detail)).not.toContain('organizationId')
    for (const query of ['', '?type=video', `?projectId=${project.id}`, `?tagId=${tag.id}`]) {
      const page = await data(await request(route('/assets' + query)), listAssetsResSchema)
      expect(page, query).toEqual({ items: [done.asset], nextCursor: null })
    }
    expect((await data(await request(route('/assets?type=image')), listAssetsResSchema)).items).toEqual([])
    const jobs = await data(await request(route('/jobs?assetId=' + done.asset.id)), listJobsResSchema)
    expect(jobs.items.map(job => job.id)).toEqual([done.jobId])
    expect(await data(await request(route('/jobs/' + done.jobId)), jobSchema)).toMatchObject({
      status: 'queued',
      progress: 0,
      attempts: 0
    })

    expect(jobs.items[0]?.assetTitle).toBe(done.asset.title)

    // @m1.1 P-7.2 A failed job can be run again: only when it is failed, only by its own organization.
    const retryRoute = route('/jobs/' + done.jobId + '/retry')
    expect((await request(retryRoute, 'POST')).status).toBe(409)
    // What the worker leaves behind when the ingest job gives up.
    await prisma.job.update({
      where: { id: done.jobId },
      data: {
        status: 'failed',
        attempts: 1,
        progress: 40,
        finishedAt: new Date(),
        error: { code: 'unreadable_media', message: 'The file could not be read as media' }
      }
    })
    await prisma.asset.update({ where: { id: done.asset.id }, data: { status: 'failed' } })
    await prisma.inboxMessage.create({
      data: {
        id: randomUUID(),
        consumer: 'worker.jobs.media.v1',
        messageId: done.jobId,
        eventType: ASSET_CREATED_EVENT,
        version: 1,
        status: 'processed',
        attemptCount: 1,
        processedAt: new Date()
      }
    })
    expect(await data(await request(route('/jobs/' + done.jobId)), jobSchema)).toMatchObject({
      status: 'failed',
      error: { code: 'unreadable_media', message: 'The file could not be read as media' }
    })
    expect(
      (await request(route('/jobs/' + done.jobId + '/retry', otherOrgId), 'POST', undefined, stranger.cookie)).status
    ).toBe(404)
    expect((await data(await request(route('/jobs/' + done.jobId)), jobSchema)).status).toBe('failed')

    const retried = await data(await request(retryRoute, 'POST', undefined, member.cookie), jobSchema)
    expect(retried).toMatchObject({
      id: done.jobId,
      status: 'queued',
      progress: 0,
      attempts: 1,
      error: null,
      finishedAt: null,
      assetTitle: done.asset.title
    })
    // The asset is being worked on again, and the worker will not ignore the job's message as a repeat.
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: done.asset.id } })).status).toBe('processing')
    expect(await prisma.inboxMessage.count({ where: { messageId: done.jobId } })).toBe(0)
    expect(await nextEvent()).toMatchObject({
      id: done.jobId,
      type: 'job.dispatch',
      version: 1,
      actor: { userId: member.id, organizationId: orgId },
      payload: { jobId: done.jobId }
    })
    expect((await request(retryRoute, 'POST')).status).toBe(409)
    expect(await app.get(AmqpConnection).channel.get(eventQueue, { noAck: true })).toBe(false)

    // Another organization cannot reach the asset or its job by id, nor borrow this organization's project or tag.
    const foreign = (path: string, method = 'GET', body?: unknown) =>
      request(route(path, otherOrgId), method, body, stranger.cookie)
    expect((await foreign('/assets/' + done.asset.id)).status).toBe(404)
    expect((await foreign('/assets/' + done.asset.id, 'PATCH', { title: 'Stolen' })).status).toBe(404)
    expect((await foreign('/assets/' + done.asset.id, 'DELETE')).status).toBe(404)
    expect((await foreign('/jobs/' + done.jobId)).status).toBe(404)
    expect((await data(await foreign('/assets'), listAssetsResSchema)).items).toEqual([])
    expect((await data(await foreign('/jobs'), listJobsResSchema)).items).toEqual([])
    expect(
      (
        await foreign('/uploads', 'POST', {
          filename: 'a.png',
          mime: 'image/png',
          sizeBytes: 10,
          projectId: project.id
        })
      ).status
    ).toBe(400)
    expect(
      (await foreign('/uploads', 'POST', { filename: 'a.png', mime: 'image/png', sizeBytes: 10, tagIds: [tag.id] }))
        .status
    ).toBe(400)

    // Editing: strict body, references must belong to the organization.
    const assetRoute = route('/assets/' + done.asset.id)
    expect((await request(assetRoute, 'PATCH', {})).status).toBe(400)
    expect((await request(assetRoute, 'PATCH', { status: 'ready' })).status).toBe(400)
    expect((await request(assetRoute, 'PATCH', { organizationId: otherOrgId })).status).toBe(400)
    expect((await request(assetRoute, 'PATCH', { projectId: randomUUID() })).status).toBe(400)
    const edited = await data(
      await request(assetRoute, 'PATCH', { title: ' Teaser v2 ', projectId: null, tagIds: [] }, member.cookie),
      assetSchema
    )
    expect(edited).toMatchObject({ title: 'Teaser v2', projectId: null, tagIds: [], createdBy: owner.id })
    expect(await prisma.assetTag.count({ where: { assetId: done.asset.id } })).toBe(0)

    // Deleting moves the asset to the trash: it leaves the library, keeps its file and can come back.
    const objectKey = { Bucket: bucket, Key: row.versions[0].storageKey }
    expect((await request(assetRoute + '/permanent', 'DELETE')).status).toBe(404)
    expect((await request(assetRoute, 'DELETE')).status).toBe(200)
    expect((await request(assetRoute, 'DELETE')).status).toBe(404)
    expect((await data(await request(route('/assets')), listAssetsResSchema)).items).toEqual([])
    const trash = await data(await request(route('/assets?trashed=true')), listAssetsResSchema)
    expect(trash.items.map(item => item.id)).toEqual([done.asset.id])
    expect(trash.items[0].deletedAt).not.toBeNull()
    expect((await request(assetRoute, 'PATCH', { title: 'Late edit' })).status).toBe(409)
    await storage.send(new HeadObjectCommand(objectKey))
    expect(
      (await request(route('/assets/' + done.asset.id + '/restore', otherOrgId), 'POST', undefined, stranger.cookie))
        .status
    ).toBe(404)
    const restored = await data(await request(assetRoute + '/restore', 'POST'), assetSchema)
    expect(restored).toMatchObject({ id: done.asset.id, deletedAt: null })
    expect((await request(assetRoute + '/restore', 'POST')).status).toBe(404)

    // Only a purge from the trash removes rows and the stored object.
    expect((await request(assetRoute, 'DELETE')).status).toBe(200)
    expect(
      (
        await request(
          route('/assets/' + done.asset.id + '/permanent', otherOrgId),
          'DELETE',
          undefined,
          stranger.cookie
        )
      ).status
    ).toBe(404)
    expect((await request(assetRoute + '/permanent', 'DELETE')).status).toBe(200)
    expect(await prisma.asset.findUnique({ where: { id: done.asset.id } })).toBeNull()
    expect(await prisma.assetVersion.count({ where: { assetId: done.asset.id } })).toBe(0)
    await expect(storage.send(new HeadObjectCommand(objectKey))).rejects.toMatchObject({
      $metadata: { httpStatusCode: 404 }
    })
    expect((await request(assetRoute)).status).toBe(404)
    expect((await request(assetRoute, 'DELETE')).status).toBe(404)
  })

  it('keeps projects and tags unique per organization and invisible across organizations', async () => {
    const project = await data(await request(route('/projects'), 'POST', { name: 'Campaign' }), projectSchema, 201)
    const tag = await data(await request(route('/tags'), 'POST', { name: 'hero', color: '#B4C38C' }), tagSchema, 201)
    expect((await request(route('/projects'), 'POST', { name: '  Campaign ' })).status).toBe(409)
    expect((await request(route('/tags'), 'POST', { name: 'hero ' })).status).toBe(409)
    for (const body of [{}, { name: '  ' }, { name: 'x', color: 'green' }, { name: 'x', organizationId: otherOrgId }]) {
      expect((await request(route('/projects'), 'POST', body)).status).toBe(400)
      expect((await request(route('/tags'), 'POST', body)).status).toBe(400)
    }

    // The same names are free in another organization, and each side only lists its own.
    const foreign = (path: string, method = 'GET', body?: unknown) =>
      request(route(path, otherOrgId), method, body, stranger.cookie)
    const foreignProject = await data(await foreign('/projects', 'POST', { name: 'Campaign' }), projectSchema, 201)
    expect((await data(await foreign('/projects'), listProjectsResSchema)).items).toEqual([foreignProject])
    expect((await data(await foreign('/tags'), listTagsResSchema)).items).toEqual([])
    expect((await foreign('/projects/' + project.id, 'PATCH', { name: 'Stolen' })).status).toBe(404)
    expect((await foreign('/projects/' + project.id, 'DELETE')).status).toBe(404)
    expect((await foreign('/tags/' + tag.id, 'PATCH', { name: 'Stolen' })).status).toBe(404)
    expect((await foreign('/tags/' + tag.id, 'DELETE')).status).toBe(404)

    const renamed = await data(
      await request(route('/projects/' + project.id), 'PATCH', { name: 'Campaign 2027', sortOrder: 2 }, member.cookie),
      projectSchema
    )
    expect(renamed).toMatchObject({ id: project.id, name: 'Campaign 2027', sortOrder: 2 })
    expect(await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).toMatchObject({
      organizationId: orgId,
      userId: owner.id,
      name: 'Campaign 2027'
    })
    expect((await request(route('/tags/' + tag.id), 'PATCH', { color: null })).status).toBe(200)
    const tags = await data(await request(route('/tags')), listTagsResSchema)
    expect(tags.items.find(item => item.id === tag.id)).toMatchObject({ name: 'hero', color: null })

    expect((await request(route('/projects/' + project.id), 'DELETE')).status).toBe(200)
    expect((await request(route('/tags/' + tag.id), 'DELETE')).status).toBe(200)
    expect((await request(route('/projects/' + project.id), 'DELETE')).status).toBe(404)
    expect(await prisma.project.count({ where: { id: foreignProject.id } })).toBe(1)
  })

  it('@m1.1 P-4.1 P-4.3 P-4.5 filters the library by type, time, project and tags, edits in batches and keeps a trash', async () => {
    const project = await data(await request(route('/projects'), 'POST', { name: 'Library' }), projectSchema, 201)
    const hero = await data(await request(route('/tags'), 'POST', { name: 'lib-hero' }), tagSchema, 201)
    const draft = await data(await request(route('/tags'), 'POST', { name: 'lib-draft' }), tagSchema, 201)
    const foreign = (path: string, method = 'GET', body?: unknown) =>
      request(route(path, otherOrgId), method, body, stranger.cookie)

    // Five assets across three days; the newest is listed first.
    const day = (n: number) => new Date(Date.UTC(2026, 10, n, 12))
    const seed = [
      {
        title: 'Coast video',
        type: 'video' as const,
        mime: 'video/mp4',
        at: day(10),
        projectId: project.id,
        tags: [hero.id, draft.id]
      },
      {
        title: 'Coast still',
        type: 'image' as const,
        mime: 'image/png',
        at: day(11),
        projectId: project.id,
        tags: [hero.id]
      },
      { title: 'Voice memo', type: 'audio' as const, mime: 'audio/mpeg', at: day(12), projectId: null, tags: [] },
      {
        title: 'City video',
        type: 'video' as const,
        mime: 'video/mp4',
        // An hour after the memo: equal timestamps would fall back to the random id for order.
        at: new Date(day(12).getTime() + 60 * 60 * 1000),
        projectId: null,
        tags: [draft.id]
      },
      { title: 'Notes', type: 'doc' as const, mime: 'text/markdown', at: day(13), projectId: null, tags: [] }
    ].map(item => ({ ...item, id: randomUUID() }))
    for (const item of seed) {
      await prisma.asset.create({
        data: {
          id: item.id,
          organizationId: orgId,
          userId: owner.id,
          type: item.type,
          title: item.title,
          projectId: item.projectId,
          status: 'ready',
          mime: item.mime,
          sizeBytes: 10n,
          createdAt: item.at,
          updatedAt: item.at,
          tags: { create: item.tags.map(tagId => ({ tagId, organizationId: orgId, userId: owner.id })) }
        }
      })
    }
    const [coastVideo, coastStill, memo, cityVideo, notes] = seed
    const outsider = await prisma.asset.create({
      data: {
        id: randomUUID(),
        organizationId: otherOrgId,
        userId: stranger.id,
        type: 'video',
        title: 'Coast video',
        status: 'ready',
        mime: 'video/mp4',
        sizeBytes: 10n
      }
    })
    const titles = async (query: string, session = owner.cookie) =>
      (await data(await request(route('/assets' + query), 'GET', undefined, session), listAssetsResSchema)).items.map(
        item => item.title
      )

    expect(await titles('')).toEqual(['Notes', 'City video', 'Voice memo', 'Coast still', 'Coast video'])
    expect(await titles('?types=video')).toEqual(['City video', 'Coast video'])
    expect(await titles('?types=video,audio', member.cookie)).toEqual(['City video', 'Voice memo', 'Coast video'])
    expect(await titles(`?projectId=${project.id}`)).toEqual(['Coast still', 'Coast video'])
    expect(await titles('?projectId=none')).toEqual(['Notes', 'City video', 'Voice memo'])
    expect(await titles(`?tagIds=${hero.id}`)).toEqual(['Coast still', 'Coast video'])
    // Several tags mean "has all of them".
    expect(await titles(`?tagIds=${hero.id},${draft.id}`)).toEqual(['Coast video'])
    // From is inclusive, to is exclusive.
    expect(await titles(`?createdFrom=${day(11).toISOString()}&createdTo=${day(13).toISOString()}`)).toEqual([
      'City video',
      'Voice memo',
      'Coast still'
    ])
    expect(await titles('?q=coast')).toEqual(['Coast still', 'Coast video'])
    // The acceptance combination: type + time window + project + tag; dropping one condition widens the result.
    const combined = `?types=video&createdFrom=${day(9).toISOString()}&projectId=${project.id}&tagIds=${hero.id}`
    expect(await titles(combined)).toEqual(['Coast video'])
    expect(await titles(combined.replace('types=video&', ''))).toEqual(['Coast still', 'Coast video'])
    // Filters and paging compose.
    const firstPage = await data(await request(route('/assets?types=video,audio&limit=2')), listAssetsResSchema)
    expect(firstPage.items.map(item => item.title)).toEqual(['City video', 'Voice memo'])
    expect(await titles(`?types=video,audio&limit=2&cursor=${firstPage.nextCursor}`)).toEqual(['Coast video'])
    for (const bad of [
      '?types=pdf',
      '?tagIds=x',
      '?createdFrom=yesterday',
      '?trashed=1',
      '?organizationId=' + otherOrgId
    ]) {
      expect((await request(route('/assets' + bad))).status, bad).toBe(400)
    }
    expect(
      (await request(route(`/assets?createdFrom=${day(12).toISOString()}&createdTo=${day(11).toISOString()}`))).status
    ).toBe(400)
    // Another organization cannot filter by this organization's project or tag into its rows.
    expect((await data(await foreign(`/assets?projectId=${project.id}`), listAssetsResSchema)).items).toEqual([])
    expect((await data(await foreign(`/assets?tagIds=${hero.id}`), listAssetsResSchema)).items).toEqual([])

    // Batch edits answer with the ids they applied to and skip ids they may not touch.
    const batch = async (ids: string[], action: unknown, session = owner.cookie) =>
      (
        await data(await request(route('/assets/batch'), 'POST', { ids, action }, session), assetBatchResSchema)
      ).ids.sort()
    const all = [memo.id, cityVideo.id, outsider.id, randomUUID()]
    expect(await batch(all, { type: 'move', projectId: project.id })).toEqual([memo.id, cityVideo.id].sort())
    expect(await titles(`?projectId=${project.id}`)).toEqual(['City video', 'Voice memo', 'Coast still', 'Coast video'])
    expect(
      await batch([memo.id, coastStill.id], { type: 'addTags', tagIds: [draft.id, hero.id] }, member.cookie)
    ).toHaveLength(2)
    expect(await titles(`?tagIds=${hero.id},${draft.id}`)).toEqual(['Voice memo', 'Coast still', 'Coast video'])
    expect(await prisma.assetTag.count({ where: { assetId: coastStill.id } })).toBe(2)
    expect(await batch([memo.id], { type: 'removeTags', tagIds: [hero.id, draft.id] })).toEqual([memo.id])
    expect(await prisma.assetTag.count({ where: { assetId: memo.id } })).toBe(0)
    expect(await batch([memo.id], { type: 'move', projectId: null })).toEqual([memo.id])
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: outsider.id } })).projectId).toBeNull()
    for (const [ids, action] of [
      [[memo.id], { type: 'move', projectId: randomUUID() }],
      [[memo.id], { type: 'addTags', tagIds: [randomUUID()] }],
      [[], { type: 'trash' }],
      [[memo.id], { type: 'shred' }],
      [['nope'], { type: 'trash' }]
    ] as const) {
      expect((await request(route('/assets/batch'), 'POST', { ids, action })).status, JSON.stringify(action)).toBe(400)
    }
    expect(
      (await request(route('/assets/batch'), 'POST', { ids: [memo.id], action: { type: 'trash' } }, '')).status
    ).toBe(401)
    expect(
      (await request(route('/assets/batch'), 'POST', { ids: [memo.id], action: { type: 'trash' } }, stranger.cookie))
        .status
    ).toBe(403)
    expect(
      (
        await data(
          await foreign('/assets/batch', 'POST', { ids: [memo.id], action: { type: 'trash' } }),
          assetBatchResSchema
        )
      ).ids
    ).toEqual([])

    // Trash, restore and purge in batches; a purge only takes what is already in the trash.
    expect(await batch([memo.id, notes.id, outsider.id], { type: 'trash' })).toEqual([memo.id, notes.id].sort())
    expect(await batch([memo.id], { type: 'trash' })).toEqual([])
    expect(await titles('')).toEqual(['City video', 'Coast still', 'Coast video'])
    expect(await titles('?trashed=true')).toEqual(['Notes', 'Voice memo'])
    expect(await titles('?trashed=true&types=doc')).toEqual(['Notes'])
    expect(await batch([memo.id, cityVideo.id], { type: 'move', projectId: project.id })).toEqual([cityVideo.id])
    expect(await batch([memo.id, cityVideo.id], { type: 'restore' })).toEqual([memo.id])
    expect(await batch([notes.id, coastVideo.id], { type: 'purge' })).toEqual([notes.id])
    expect(await prisma.asset.count({ where: { id: { in: [notes.id, coastVideo.id] } } })).toBe(1)
    expect(await prisma.asset.count({ where: { id: outsider.id, deletedAt: null } })).toBe(1)

    // Saved views are private to their owner and may only point at this organization's projects and tags.
    const filter = { types: ['video'], projectId: project.id, tagIds: [hero.id], range: 'last7d' }
    const view = await data(
      await request(route('/views'), 'POST', { name: ' Launch videos ', filter }),
      savedViewSchema,
      201
    )
    expect(view).toMatchObject({ name: 'Launch videos', filter, sortOrder: 0 })
    expect((await request(route('/views'), 'POST', { name: 'Launch videos', filter })).status).toBe(409)
    for (const body of [
      { name: 'A', filter: {} },
      { name: 'A', filter: { range: 'today', createdFrom: day(10).toISOString() } },
      { name: 'A', filter: { projectId: randomUUID() } },
      { name: 'A', filter: { tagIds: [randomUUID()] } },
      { name: '', filter },
      { name: 'A', filter, organizationId: otherOrgId }
    ]) {
      expect((await request(route('/views'), 'POST', body)).status, JSON.stringify(body)).toBe(400)
    }
    const second = await data(
      await request(route('/views'), 'POST', { name: 'Loose', filter: { projectId: 'none' } }),
      savedViewSchema,
      201
    )
    expect(second.sortOrder).toBe(1)
    expect((await data(await request(route('/views')), listSavedViewsResSchema)).items.map(item => item.name)).toEqual([
      'Launch videos',
      'Loose'
    ])
    expect(
      (await data(await request(route('/views'), 'GET', undefined, member.cookie), listSavedViewsResSchema)).items
    ).toEqual([])
    expect((await request(route('/views/' + view.id), 'PATCH', { name: 'Mine now' }, member.cookie)).status).toBe(404)
    expect((await request(route('/views/' + view.id), 'DELETE', undefined, member.cookie)).status).toBe(404)
    expect((await foreign('/views/' + view.id, 'PATCH', { name: 'Stolen' })).status).toBe(404)
    expect((await foreign('/views', 'POST', { name: 'Borrowed', filter: { projectId: project.id } })).status).toBe(400)
    expect((await request(route('/views'), 'GET', undefined, stranger.cookie)).status).toBe(403)
    const renamed = await data(
      await request(route('/views/' + view.id), 'PATCH', {
        name: 'Images',
        filter: { types: ['image'] },
        sortOrder: 5
      }),
      savedViewSchema
    )
    expect(renamed).toMatchObject({ id: view.id, name: 'Images', filter: { types: ['image'] }, sortOrder: 5 })
    expect((await request(route('/views/' + view.id), 'PATCH', { name: 'Loose' })).status).toBe(409)
    expect(await prisma.savedView.findUniqueOrThrow({ where: { id: view.id } })).toMatchObject({
      organizationId: orgId,
      userId: owner.id
    })
    expect((await request(route('/views/' + view.id), 'DELETE')).status).toBe(200)
    expect((await request(route('/views/' + view.id), 'DELETE')).status).toBe(404)
  })

  it('@m1.1 C-2.5 P-4.4 shows duplicates and serves thumbnails and downloads through signed URLs, per organization', async () => {
    const versionDownloadResSchema = z.object({ url: z.string().url(), expiresAt: z.string() })
    const firstId = randomUUID()
    const copyId = randomUUID()
    const originalId = randomUUID()
    const thumbnailId = randomUUID()
    const originalKey = `org/${orgId}/asset/${copyId}/${originalId}/海岸 clip.png`
    const thumbnailKey = `org/${orgId}/asset/${copyId}/${thumbnailId}/thumbnail.webp`
    const png = randomBytes(256)
    const webp = randomBytes(64)
    await storage.send(new PutObjectCommand({ Bucket: bucket, Key: originalKey, Body: png, ContentType: 'image/png' }))
    await storage.send(
      new PutObjectCommand({ Bucket: bucket, Key: thumbnailKey, Body: webp, ContentType: 'image/webp' })
    )
    const base = {
      organizationId: orgId,
      userId: owner.id,
      type: 'image' as const,
      source: 'upload' as const,
      status: 'ready' as const,
      mime: 'image/png',
      sizeBytes: BigInt(png.length),
      contentHash: 'a'.repeat(64)
    }
    // What the ingest job leaves behind: the second upload of the same file points at the first.
    await prisma.asset.create({ data: { ...base, id: firstId, title: 'Coast first' } })
    await prisma.asset.create({ data: { ...base, id: copyId, title: 'Coast again', duplicateOfId: firstId } })
    const version = { assetId: copyId, organizationId: orgId, userId: owner.id }
    await prisma.assetVersion.createMany({
      data: [
        {
          ...version,
          id: originalId,
          kind: 'original',
          storageKey: originalKey,
          mime: 'image/png',
          sizeBytes: BigInt(png.length)
        },
        {
          ...version,
          id: thumbnailId,
          kind: 'rendition',
          storageKey: thumbnailKey,
          mime: 'image/webp',
          sizeBytes: BigInt(webp.length),
          params: { role: 'thumbnail' }
        }
      ]
    })

    const listed = await data(await request(route('/assets?q=Coast%20')), listAssetsResSchema)
    const first = listed.items.find(item => item.id === firstId)
    const copy = listed.items.find(item => item.id === copyId)
    expect(first).toMatchObject({ duplicateOfId: null, thumbnailUrl: null })
    expect(copy?.duplicateOfId).toBe(firstId)
    expect(JSON.stringify(listed)).not.toMatch(/storageKey|thumbnailKey/)

    // The thumbnail URL works as a bare GET (an <img> tag) and stays the same within the hour.
    const thumbnail = await fetch(copy?.thumbnailUrl as string)
    expect(thumbnail.status).toBe(200)
    expect(thumbnail.headers.get('content-type')).toBe('image/webp')
    expect(Buffer.from(await thumbnail.arrayBuffer()).equals(webp)).toBe(true)
    const detail = await data(await request(route('/assets/' + copyId)), assetDetailSchema)
    expect(detail.thumbnailUrl).toBe(copy?.thumbnailUrl)
    expect(detail.versions.map(item => item.id).sort()).toEqual([originalId, thumbnailId].sort())

    // Downloads: a signed URL per version that names the file, UTF-8 title included.
    const downloadRoute = route(`/assets/${copyId}/versions/${originalId}/download`)
    const download = await data(await request(downloadRoute), versionDownloadResSchema)
    const ttl = new Date(download.expiresAt).getTime() - Date.now()
    expect(ttl).toBeGreaterThan(14 * 60 * 1000)
    expect(ttl).toBeLessThanOrEqual(15 * 60 * 1000)
    const file = await fetch(download.url)
    expect(file.status).toBe(200)
    expect(file.headers.get('content-disposition')).toBe(
      `attachment; filename="__ clip.png"; filename*=UTF-8''${encodeURIComponent('海岸 clip.png')}`
    )
    expect(Buffer.from(await file.arrayBuffer()).equals(png)).toBe(true)
    const inline = await data(await request(downloadRoute + '?disposition=inline'), versionDownloadResSchema)
    expect((await fetch(inline.url)).headers.get('content-disposition')).toMatch(/^inline; /)
    // A tampered URL is refused by storage.
    expect((await fetch(download.url.replace(/X-Amz-Signature=[0-9a-f]{8}/, 'X-Amz-Signature=00000000'))).status).toBe(
      403
    )

    // Wrong input, another asset's version, no session, another organization.
    expect((await request(downloadRoute + '?disposition=other')).status).toBe(400)
    expect((await request(route(`/assets/${firstId}/versions/${originalId}/download`))).status).toBe(404)
    expect((await request(route(`/assets/${copyId}/versions/${randomUUID()}/download`))).status).toBe(404)
    expect((await request(downloadRoute, 'GET', undefined, '')).status).toBe(401)
    expect((await request(downloadRoute, 'GET', undefined, stranger.cookie)).status).toBe(403)
    expect(
      (
        await request(
          route(`/assets/${copyId}/versions/${originalId}/download`, otherOrgId),
          'GET',
          undefined,
          stranger.cookie
        )
      ).status
    ).toBe(404)
    expect((await request(downloadRoute, 'GET', undefined, member.cookie)).status).toBe(200)

    // Removing the first copy for good clears the duplicate mark instead of blocking the purge.
    expect((await request(route('/assets/' + firstId), 'DELETE')).status).toBe(200)
    expect((await request(route('/assets/' + firstId + '/permanent'), 'DELETE')).status).toBe(200)
    expect((await data(await request(route('/assets/' + copyId)), assetDetailSchema)).duplicateOfId).toBeNull()
  })

  it('@m1.1 P-4.2 searches titles, file names, project and tag names, inside one organization, with or without the index', async () => {
    // Worker fills the index in production; here the test writes the documents worker would write.
    const index = assetSearchIndexFromEnvironment(process.env)
    if (!index) throw new Error('This test needs ELASTICSEARCH_HOST')
    await index.ensure()
    const word = `needle${randomUUID().replace(/-/g, '').slice(0, 10)}`
    const project = await data(await request(route('/projects'), 'POST', { name: `Atlas ${word}` }), projectSchema, 201)
    const tag = await data(await request(route('/tags'), 'POST', { name: `风景${word}` }), tagSchema, 201)
    const asset = (organizationId: string, userId: string, title: string, at: Date, extra = {}) =>
      prisma.asset.create({
        data: {
          id: randomUUID(),
          organizationId,
          userId,
          type: 'image',
          title,
          status: 'ready',
          mime: 'image/png',
          sizeBytes: 10n,
          createdAt: at,
          updatedAt: at,
          ...extra
        }
      })
    const old = new Date(Date.UTC(2026, 10, 20, 12))
    const named = await asset(orgId, owner.id, 'Harbor sunrise', old, {
      projectId: project.id,
      tags: { create: { tagId: tag.id, organizationId: orgId, userId: owner.id } }
    })
    const fresh = await asset(orgId, owner.id, `${word} draft`, new Date(old.getTime() + 60_000))
    const outsider = await asset(otherOrgId, stranger.id, `Harbor ${word}`, old)
    const misfiled = await asset(otherOrgId, stranger.id, 'Misfiled', old)
    const now = new Date()
    const document = (id: string, organizationId: string, title: string, more: string[] = []) => ({
      id,
      organizationId,
      title,
      text: [title, ...more],
      updatedAt: now,
      syncedAt: now
    })
    await index.upsert([
      document(named.id, orgId, named.title, ['IMG_2041.png', project.name, tag.name]),
      document(outsider.id, otherOrgId, outsider.title),
      // What must never leak even if the index were wrong: another organization's asset filed under
      // ours, and a document whose asset is gone.
      document(misfiled.id, orgId, `Misfiled ${word}`),
      document(randomUUID(), orgId, `Ghost ${word}`)
    ])
    await index.refresh()
    const ids = async (query: string, session = owner.cookie, organizationId = orgId) =>
      (
        await data(
          await request(route('/assets?q=' + encodeURIComponent(query), organizationId), 'GET', undefined, session),
          listAssetsResSchema
        )
      ).items.map(item => item.id)

    // Through the index: words in any order and unfinished, file name, project name, tag name.
    expect(await ids('sunr harbor')).toEqual([named.id])
    expect(await ids('img 2041')).toEqual([named.id])
    expect(await ids(`atlas ${word}`)).toEqual([named.id])
    expect(await ids(`风景${word}`)).toEqual([named.id])
    // Not indexed yet, still found by its title; the result stays newest first.
    expect(await ids(word)).toEqual([fresh.id, named.id])
    expect(await ids(word, member.cookie)).toEqual([fresh.id, named.id])
    // Other filters still narrow the result.
    expect((await data(await request(route(`/assets?q=${word}&types=video`)), listAssetsResSchema)).items).toEqual([])
    // The other organization finds only its own asset, and nobody reads across.
    expect(await ids(word, stranger.cookie, otherOrgId)).toEqual([outsider.id])
    expect((await request(route('/assets?q=' + word), 'GET', undefined, stranger.cookie)).status).toBe(403)

    // Renaming a tag or removing a project stamps the assets that carried the name, so the indexer re-reads them.
    const stamp = async () => (await prisma.asset.findUniqueOrThrow({ where: { id: named.id } })).updatedAt.getTime()
    expect(await stamp()).toBe(old.getTime())
    await data(await request(route('/tags/' + tag.id), 'PATCH', { name: `山${word}` }), tagSchema)
    const afterRename = await stamp()
    expect(afterRename).toBeGreaterThan(old.getTime())
    await prisma.asset.update({ where: { id: named.id }, data: { updatedAt: old } })
    expect((await request(route('/projects/' + project.id), 'DELETE')).status).toBe(200)
    expect(await stamp()).toBeGreaterThan(old.getTime())
    await prisma.asset.update({ where: { id: named.id }, data: { updatedAt: old } })
    expect((await request(route('/tags/' + tag.id), 'DELETE')).status).toBe(200)
    expect(await stamp()).toBeGreaterThan(old.getTime())
    expect(await prisma.asset.findUniqueOrThrow({ where: { id: fresh.id } })).toMatchObject({
      updatedAt: fresh.updatedAt
    })
    await index.close()
  })

  it('@m1.4 C-3.2 A10 queues the collection of a shared link once per id, inside one organization', async () => {
    const id = randomUUID()
    const body = { id, url: 'https://blog.example.com/posts/harbor', sourceTitle: '  Harbor at dawn ' }
    const share = (payload: unknown, session?: string, organizationId = orgId) =>
      request(route('/ingest/url', organizationId), 'POST', payload, session)

    expect((await share(body, '')).status).toBe(401)
    for (const session of [stranger.cookie, admin.cookie]) {
      expect((await share(body, session)).status).toBe(403)
    }
    for (const bad of [
      {},
      { ...body, id: 'not-a-uuid' },
      { ...body, url: 'ftp://example.com/a' },
      { ...body, url: 'file:///etc/passwd' },
      { ...body, url: 'javascript:alert(1)' },
      { ...body, url: `https://example.com/${'a'.repeat(2100)}` },
      { ...body, organizationId: otherOrgId },
      { ...body, userId: stranger.id },
      { ...body, source: 'upload' },
      { ...body, projectId: randomUUID() }
    ]) {
      expect((await share(bad)).status, JSON.stringify(bad).slice(0, 120)).toBe(400)
    }
    expect(await prisma.job.count({ where: { id } })).toBe(0)

    expect(await data(await share(body, member.cookie), ingestUrlResSchema, 202)).toEqual({ jobId: id })
    expect(await prisma.job.findUniqueOrThrow({ where: { id } })).toMatchObject({
      organizationId: orgId,
      userId: member.id,
      type: 'ingest.url',
      status: 'queued',
      assetId: null,
      attempts: 0,
      input: { url: body.url, sourceTitle: 'Harbor at dawn', projectId: null, tagIds: [] }
    })
    expect(await data(await request(route('/jobs/' + id)), jobSchema)).toMatchObject({
      id,
      type: 'ingest.url',
      status: 'queued',
      assetId: null
    })

    // The phone may send a share twice (a retry after a lost answer): one job, the first request's.
    expect(await data(await share(body, member.cookie), ingestUrlResSchema, 202)).toEqual({ jobId: id })
    expect(await prisma.job.count({ where: { organizationId: orgId, type: 'ingest.url' } })).toBe(1)

    // The id belongs to the member who asked: nobody else can reuse it or see the job.
    expect((await share(body)).status).toBe(409)
    expect((await share({ ...body, url: 'https://evil.example/x' }, stranger.cookie, otherOrgId)).status).toBe(409)
    expect((await request(route('/jobs/' + id, otherOrgId), 'GET', undefined, stranger.cookie)).status).toBe(404)
    expect(await prisma.job.findUniqueOrThrow({ where: { id } })).toMatchObject({
      organizationId: orgId,
      userId: member.id,
      input: { url: body.url }
    })
  })

  it('@m1.3 C-1.1 A10 A11 queues a server-side image download once per id, inside one organization', async () => {
    const channel = app.get(AmqpConnection).channel
    const ingestQueue = `test.jobs-ingest.${randomUUID()}`
    await channel.assertQueue(ingestQueue, { exclusive: true, autoDelete: true })
    await channel.bindQueue(ingestQueue, PLATFORM_EVENT_EXCHANGE, 'jobs.ingest')
    const dispatched = async () => {
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const message = await channel.get(ingestQueue, { noAck: true })
        if (message) return JSON.parse(message.content.toString())
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      return null
    }
    const id = randomUUID()
    const body = {
      id,
      url: 'https://images.example.com/photos/harbor.jpg',
      sourceUrl: 'https://example.com/gallery',
      sourceTitle: `  ${'t'.repeat(ASSET_SOURCE_TITLE_MAX_LENGTH + 20)}`
    }
    const ingest = (payload: unknown, session?: string, organizationId = orgId) =>
      request(route('/ingest/image', organizationId), 'POST', payload, session)

    expect((await ingest(body, '')).status).toBe(401)
    for (const session of [stranger.cookie, admin.cookie]) {
      expect((await ingest(body, session)).status).toBe(403)
    }
    for (const bad of [
      {},
      { ...body, id: 'not-a-uuid' },
      { ...body, url: 'ftp://example.com/a.png' },
      { ...body, url: 'file:///etc/passwd' },
      { ...body, url: 'javascript:alert(1)' },
      { ...body, url: 'data:image/png;base64,AAAA' },
      { ...body, url: `https://example.com/${'a'.repeat(2100)}` },
      { ...body, sourceUrl: 'chrome://extensions' },
      { ...body, organizationId: otherOrgId },
      { ...body, userId: stranger.id },
      { ...body, assetId: randomUUID() }
    ]) {
      expect((await ingest(bad)).status, JSON.stringify(bad).slice(0, 120)).toBe(400)
    }
    expect(await prisma.job.count({ where: { id } })).toBe(0)

    // An address on a private network is accepted here on purpose: engine connects to nothing,
    // and the worker refuses it when it runs the job.
    expect(await data(await ingest(body, member.cookie), ingestImageResSchema, 202)).toEqual({ jobId: id })
    const row = await prisma.job.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({
      organizationId: orgId,
      userId: member.id,
      type: 'ingest.image',
      status: 'queued',
      assetId: null,
      attempts: 0,
      input: {
        url: body.url,
        sourceUrl: body.sourceUrl,
        sourceTitle: 't'.repeat(ASSET_SOURCE_TITLE_MAX_LENGTH),
        projectId: null,
        tagIds: []
      }
    })
    expect(await dispatched()).toMatchObject({
      id,
      type: 'job.dispatch',
      version: 1,
      actor: { userId: member.id, organizationId: orgId },
      payload: { jobId: id }
    })
    expect(await data(await request(route('/jobs/' + id)), jobSchema)).toMatchObject({
      id,
      type: 'ingest.image',
      status: 'queued',
      assetId: null,
      assetTitle: null
    })

    // A11: the same request again answers the same job; nothing new is stored or announced.
    expect(await data(await ingest(body, member.cookie), ingestImageResSchema, 202)).toEqual({ jobId: id })
    expect(await prisma.job.count({ where: { organizationId: orgId, type: 'ingest.image' } })).toBe(1)
    expect(await channel.get(ingestQueue, { noAck: true })).toBe(false)

    // A10: the id belongs to the member who asked. A colleague or another organization cannot
    // reuse it, learn anything about it, or change it.
    expect((await ingest(body)).status).toBe(409)
    expect((await ingest({ ...body, url: 'https://evil.example/x.png' }, stranger.cookie, otherOrgId)).status).toBe(409)
    expect((await request(route('/jobs/' + id, otherOrgId), 'GET', undefined, stranger.cookie)).status).toBe(404)
    const theirs = await data(
      await request(route('/jobs', otherOrgId), 'GET', undefined, stranger.cookie),
      listJobsResSchema
    )
    expect(theirs.items.map(job => job.id)).not.toContain(id)
    expect(await prisma.job.findUniqueOrThrow({ where: { id } })).toMatchObject({
      organizationId: orgId,
      userId: member.id,
      input: { url: body.url }
    })
    expect(await channel.get(ingestQueue, { noAck: true })).toBe(false)

    // Page details are optional.
    const bare = randomUUID()
    expect(await data(await ingest({ id: bare, url: body.url }), ingestImageResSchema, 202)).toEqual({ jobId: bare })
    expect((await prisma.job.findUniqueOrThrow({ where: { id: bare } })).input).toEqual({
      url: body.url,
      sourceUrl: null,
      sourceTitle: null,
      projectId: null,
      tagIds: []
    })

    // C-1.5: the image is filed under the project and tags chosen in the extension's popup; ones
    // the workspace does not have (another organization's included) are refused and queue nothing.
    const project = await data(
      await request(route('/projects'), 'POST', { name: `Clips ${randomUUID().slice(0, 8)}` }),
      projectSchema,
      201
    )
    const tag = await data(
      await request(route('/tags'), 'POST', { name: `web ${randomUUID().slice(0, 8)}` }),
      tagSchema,
      201
    )
    const theirProject = await prisma.project.create({
      data: { id: randomUUID(), organizationId: otherOrgId, userId: stranger.id, name: 'Theirs' }
    })
    for (const filing of [{ projectId: randomUUID() }, { projectId: theirProject.id }, { tagIds: [randomUUID()] }]) {
      const refused = randomUUID()
      expect((await ingest({ id: refused, url: body.url, ...filing })).status, JSON.stringify(filing)).toBe(400)
      expect(await prisma.job.count({ where: { id: refused } })).toBe(0)
    }
    const filed = randomUUID()
    await data(
      await ingest({ id: filed, url: body.url, projectId: project.id, tagIds: [tag.id, tag.id] }),
      ingestImageResSchema,
      202
    )
    expect((await prisma.job.findUniqueOrThrow({ where: { id: filed } })).input).toMatchObject({
      projectId: project.id,
      tagIds: [tag.id]
    })
    await channel.deleteQueue(ingestQueue)
  })

  it('@m1.3 C-1.4 A7 A8 A10 A11 offers and queues video downloads only for sites that are switched on', async () => {
    const channel = app.get(AmqpConnection).channel
    const ingestQueue = `test.jobs-ingest.${randomUUID()}`
    await channel.assertQueue(ingestQueue, { exclusive: true, autoDelete: true })
    await channel.bindQueue(ingestQueue, PLATFORM_EVENT_EXCHANGE, 'jobs.ingest')
    const dispatched = async () => {
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const message = await channel.get(ingestQueue, { noAck: true })
        if (message) return JSON.parse(message.content.toString())
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      return null
    }
    const page = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    const moved = 'https://www.youtube.com/clip/Ugkx-new-layout'
    const ingest = (payload: unknown, session?: string, organizationId = orgId) =>
      request(route('/ingest/video', organizationId), 'POST', payload, session)
    // Signed out on purpose: the extension asks before anyone has signed in.
    const sites = async () =>
      (await data(await request('/api/v1/video-sites', 'GET', undefined, ''), listVideoSitesResSchema)).sites
    const refusal = async (response: Response) => {
      expect(response.status).toBe(400)
      return JSON.stringify(await response.json())
    }
    const flags = ['extension.video-capture', 'extension.video-capture.youtube']
    const switchOn = (keys: string[]) =>
      prisma.featureFlag.createMany({ data: keys.map(key => ({ key, enabled: true, updatedAt: new Date() })) })
    await prisma.featureFlag.deleteMany({ where: { key: { startsWith: 'extension.video-capture' } } })
    await prisma.videoSiteRule.deleteMany({})

    try {
      // A7: as shipped no site is offered and no download is accepted, whoever asks.
      expect(await sites()).toEqual([])
      const id = randomUUID()
      const body = { id, url: page, sourceTitle: 'Harbor at dawn - YouTube' }
      expect((await ingest(body, '')).status).toBe(401)
      for (const session of [stranger.cookie, admin.cookie]) {
        expect((await ingest(body, session)).status).toBe(403)
      }
      expect(await refusal(await ingest(body, member.cookie))).toContain('site_not_enabled')
      expect(await prisma.job.count({ where: { id } })).toBe(0)

      // Still nothing with only the switch for all sites: each site has its own.
      await switchOn(flags.slice(0, 1))
      await new Promise(resolve => setTimeout(resolve, VIDEO_SITE_CACHE_MS + 500))
      expect(await sites()).toEqual([])
      expect(await refusal(await ingest(body, member.cookie))).toContain('site_not_enabled')

      // One site on: its rule is handed out, and only its video pages are accepted.
      await switchOn(flags.slice(1))
      await expect
        .poll(sites, { timeout: VIDEO_SITE_CACHE_MS + 5_000, interval: 1_000 })
        .toEqual(DEFAULT_VIDEO_SITE_RULES.filter(rule => rule.site === 'youtube'))
      for (const bad of [
        {},
        { ...body, id: 'not-a-uuid' },
        { ...body, url: 'file:///etc/passwd' },
        { ...body, url: `https://www.youtube.com/watch?v=${'a'.repeat(2100)}` },
        { ...body, site: 'youtube' },
        { ...body, organizationId: otherOrgId },
        { ...body, userId: stranger.id }
      ]) {
        expect((await ingest(bad)).status, JSON.stringify(bad).slice(0, 120)).toBe(400)
      }
      for (const url of [
        'https://www.bilibili.com/video/BV1xx411c7mD',
        'https://www.youtube.com/feed/subscriptions',
        'https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
        moved
      ]) {
        expect(await refusal(await ingest({ ...body, url }, member.cookie)), url).toContain('site_not_enabled')
      }
      expect(await prisma.job.count({ where: { organizationId: orgId, type: 'ingest.video' } })).toBe(0)
      expect(await channel.get(ingestQueue, { noAck: true })).toBe(false)

      expect(await data(await ingest(body, member.cookie), ingestVideoResSchema, 202)).toEqual({ jobId: id })
      const row = await prisma.job.findUniqueOrThrow({ where: { id } })
      expect(row).toMatchObject({
        organizationId: orgId,
        userId: member.id,
        type: 'ingest.video',
        status: 'queued',
        assetId: null,
        input: { url: page, site: 'youtube', sourceTitle: 'Harbor at dawn - YouTube', projectId: null, tagIds: [] }
      })
      expect(await dispatched()).toMatchObject({
        id,
        type: 'job.dispatch',
        actor: { userId: member.id, organizationId: orgId },
        payload: { jobId: id }
      })

      // A11: the same request again answers the same job and queues nothing more.
      expect(await data(await ingest(body, member.cookie), ingestVideoResSchema, 202)).toEqual({ jobId: id })
      expect(await prisma.job.count({ where: { organizationId: orgId, type: 'ingest.video' } })).toBe(1)
      expect(await channel.get(ingestQueue, { noAck: true })).toBe(false)
      // A10: the id is not usable from another organization, and a project of theirs cannot be filed under.
      expect((await ingest(body, stranger.cookie, otherOrgId)).status).toBe(409)
      const theirProject = await prisma.project.create({
        data: { id: randomUUID(), organizationId: otherOrgId, userId: stranger.id, name: `Theirs ${randomUUID()}` }
      })
      const refused = randomUUID()
      expect(await refusal(await ingest({ id: refused, url: page, projectId: theirProject.id }))).toContain(
        'unknown_project_or_tag'
      )
      expect(await prisma.job.count({ where: { id: refused } })).toBe(0)

      // A8: the site moves its videos. A stored rule is handed out in place of the built-in one,
      // and the new address is accepted with no change to the server's or the extension's code.
      const rule = { site: 'youtube' as const, hosts: ['www.youtube.com'], pages: ['^/clip/[\\w-]+'], player: null }
      await prisma.videoSiteRule.create({ data: rule })
      await expect.poll(sites, { timeout: VIDEO_SITE_CACHE_MS + 5_000, interval: 1_000 }).toEqual([rule])
      const next = randomUUID()
      expect(await data(await ingest({ id: next, url: moved }), ingestVideoResSchema, 202)).toEqual({ jobId: next })
      expect(await refusal(await ingest({ id: randomUUID(), url: page }))).toContain('site_not_enabled')
    } finally {
      await prisma.featureFlag.deleteMany({ where: { key: { in: flags } } })
      await prisma.videoSiteRule.deleteMany({})
      await channel.deleteQueue(ingestQueue)
    }
  }, 120_000)

  it('@m1.1 P-7.1 reports what an organization keeps: assets per type, and stored bytes with versions and trash', async () => {
    // A workspace of its own, so earlier tests do not move the numbers.
    const usageOrgId = (await createOrganization(owner.id)).id
    const usage = (cookie?: string, organizationId = usageOrgId) =>
      request(route('/usage', organizationId), 'GET', undefined, cookie)
    expect(await data(await usage(), usageSchema)).toEqual({
      assetCount: 0,
      trashedCount: 0,
      storageBytes: 0,
      byType: ['image', 'video', 'audio', 'doc'].map(type => ({ type, count: 0, bytes: 0 }))
    })

    const keep = async (
      organizationId: string,
      type: 'image' | 'video' | 'audio' | 'doc',
      sizes: number[],
      deletedAt: Date | null = null
    ) => {
      const id = randomUUID()
      await prisma.asset.create({
        data: {
          id,
          organizationId,
          userId: owner.id,
          type,
          title: `usage ${type}`,
          source: 'upload',
          status: 'ready',
          mime: 'application/octet-stream',
          sizeBytes: sizes[0] ?? 0,
          deletedAt,
          versions: {
            create: sizes.map((sizeBytes, index) => ({
              id: randomUUID(),
              organizationId,
              userId: owner.id,
              kind: index === 0 ? ('original' as const) : ('rendition' as const),
              storageKey: `usage/${id}/${index}`,
              mime: 'application/octet-stream',
              sizeBytes
            }))
          }
        }
      })
    }
    // A video with a preview and a thumbnail, a second video, an image in the trash, a note, and a file larger than 32 bits.
    await keep(usageOrgId, 'video', [1000, 200, 30])
    await keep(usageOrgId, 'video', [5_000_000_000])
    await keep(usageOrgId, 'image', [400, 40], new Date())
    await keep(usageOrgId, 'doc', [7])
    // Another organization's files never count here.
    await keep(otherOrgId, 'audio', [999_999])

    expect(await data(await usage(), usageSchema)).toEqual({
      assetCount: 3,
      trashedCount: 1,
      storageBytes: 5_000_001_677,
      byType: [
        { type: 'image', count: 0, bytes: 440 },
        { type: 'video', count: 2, bytes: 5_000_001_230 },
        { type: 'audio', count: 0, bytes: 0 },
        { type: 'doc', count: 1, bytes: 7 }
      ]
    })
    expect((await usage('')).status).toBe(401)
    expect((await usage(stranger.cookie)).status).toBe(403)
    expect((await data(await usage(stranger.cookie, otherOrgId), usageSchema)).byType[2]).toMatchObject({
      type: 'audio',
      count: 1
    })
  })

  it('@m1.4 C-2.3 takes a whole file as one part when the client asks for a single part', async () => {
    // A workspace of its own, so earlier tests do not move the numbers.
    const singleOrgId = (await createOrganization(owner.id)).id
    // Larger than the default part, so an ordinary upload would have used two parts.
    const bytes = randomBytes(UPLOAD_DEFAULT_PART_SIZE + 2048)
    const session = await data(
      await request(route('/uploads', singleOrgId), 'POST', {
        filename: 'walk.mov',
        mime: 'video/quicktime',
        sizeBytes: bytes.length,
        singlePart: true
      }),
      uploadSessionSchema,
      201
    )
    expect(session).toMatchObject({ partSize: bytes.length, partCount: 1 })
    const uploadRoute = route('/uploads/' + session.uploadId, singleOrgId)
    expect((await request(uploadRoute + '/parts', 'POST', { partNumbers: [2] })).status).toBe(400)

    const signed = await data(
      await request(uploadRoute + '/parts', 'POST', { partNumbers: [1] }),
      signUploadPartsResSchema
    )
    const etag = await putPart(signed.parts[0].url, bytes)
    const done = await data(
      await request(uploadRoute + '/complete', 'POST', { parts: [{ partNumber: 1, etag }] }),
      completeUploadResSchema
    )

    expect(done.asset).toMatchObject({ type: 'video', title: 'walk', sizeBytes: bytes.length })
    expect(await prisma.asset.count({ where: { organizationId: singleOrgId } })).toBe(1)
  })

  it('@m1.4 D5 lists a person’s notifications inside one organization, marks them read, and keeps phones per person', async () => {
    const seed = async (organizationId: string, userId: string, at: string, kind = 'job.succeeded') => {
      const jobId = randomUUID()
      await prisma.job.create({
        data: { id: jobId, organizationId, userId, type: 'ingest.url', status: 'succeeded', progress: 100 }
      })
      const id = randomUUID()
      await prisma.notification.create({
        data: {
          id,
          organizationId,
          userId,
          kind,
          jobId,
          jobType: 'ingest.url',
          title: 'A long read',
          errorCode: kind === 'job.failed' ? 'url_failed' : null,
          createdAt: new Date(at)
        }
      })
      return id
    }
    const first = await seed(orgId, owner.id, '2026-12-19T10:00:00.000Z')
    const second = await seed(orgId, owner.id, '2026-12-19T11:00:00.000Z', 'job.failed')
    const third = await seed(orgId, owner.id, '2026-12-19T12:00:00.000Z')
    const colleagues = await seed(orgId, member.id, '2026-12-19T12:30:00.000Z')
    const elsewhere = await seed(otherOrgId, stranger.id, '2026-12-19T13:00:00.000Z')

    // Newest first, in pages, and only the caller's own in this organization.
    const page = await data(await request(route('/notifications?limit=2')), listNotificationsResSchema)
    expect(page.items.map(item => item.id)).toEqual([third, second])
    expect(page.items[1]).toMatchObject({ kind: 'job.failed', errorCode: 'url_failed', title: 'A long read' })
    expect(page.unread).toBe(3)
    const rest = await data(
      await request(route(`/notifications?limit=2&cursor=${encodeURIComponent(page.nextCursor ?? '')}`)),
      listNotificationsResSchema
    )
    expect(rest.items.map(item => item.id)).toEqual([first])
    expect(rest.nextCursor).toBeNull()
    const theirs = await data(
      await request(route('/notifications'), 'GET', undefined, member.cookie),
      listNotificationsResSchema
    )
    expect(theirs.items.map(item => item.id)).toEqual([colleagues])

    // No session, no membership, another organization's path: nothing is listed or changed.
    expect((await request(route('/notifications'), 'GET', undefined, '')).status).toBe(401)
    expect((await request(route('/notifications'), 'GET', undefined, stranger.cookie)).status).toBe(403)
    expect((await request(route('/notifications', otherOrgId))).status).toBe(403)
    expect((await request(route('/notifications/read'), 'POST', { ids: [first] }, stranger.cookie)).status).toBe(403)
    expect((await request(route('/notifications/read'), 'POST', { ids: [] })).status).toBe(400)
    expect((await request(route('/notifications/read'), 'POST', { all: true })).status).toBe(400)

    // Marking someone else's notification read changes nothing, here or in another organization.
    const untouched = await data(
      await request(route('/notifications/read'), 'POST', { ids: [colleagues, elsewhere] }),
      markNotificationsReadResSchema
    )
    expect(untouched.unread).toBe(3)
    expect(
      await prisma.notification.count({ where: { id: { in: [colleagues, elsewhere] }, readAt: { not: null } } })
    ).toBe(0)

    const one = await data(
      await request(route('/notifications/read'), 'POST', { ids: [second] }),
      markNotificationsReadResSchema
    )
    expect(one.unread).toBe(2)
    const all = await data(await request(route('/notifications/read'), 'POST', {}), markNotificationsReadResSchema)
    expect(all.unread).toBe(0)
    const after = await data(await request(route('/notifications')), listNotificationsResSchema)
    expect(after.items.every(item => item.readAt !== null)).toBe(true)
    expect(
      await prisma.notification.count({ where: { id: { in: [colleagues, elsewhere] }, readAt: { not: null } } })
    ).toBe(0)

    // A phone registers for the person signed in on it, whatever organization they look at.
    const devices = '/api/v1/push-devices'
    const token = `ExponentPushToken[${randomUUID()}]`
    expect((await request(devices, 'POST', { token, platform: 'ios' }, '')).status).toBe(401)
    for (const body of [{}, { token }, { token, platform: 'web' }, { token, platform: 'ios', userId: stranger.id }]) {
      expect((await request(devices, 'POST', body)).status, JSON.stringify(body)).toBe(400)
    }
    await data(await request(devices, 'POST', { token, platform: 'ios', locale: 'zh-Hans-CN' }), pushDeviceResSchema)
    // Sent again on every launch: still one row.
    await data(await request(devices, 'POST', { token, platform: 'ios', locale: 'en-US' }), pushDeviceResSchema)
    expect(await prisma.pushDevice.findMany({ where: { token } })).toEqual([
      expect.objectContaining({ userId: owner.id, platform: 'ios', locale: 'en-US' })
    ])

    // Someone else cannot remove it; signing in on the same phone moves it to them.
    await data(await request(devices + '/remove', 'POST', { token }, stranger.cookie), pushDeviceResSchema)
    expect(await prisma.pushDevice.count({ where: { token, userId: owner.id } })).toBe(1)
    await data(await request(devices, 'POST', { token, platform: 'ios' }, member.cookie), pushDeviceResSchema)
    expect(await prisma.pushDevice.findMany({ where: { token } })).toEqual([
      expect.objectContaining({ userId: member.id, locale: null })
    ])
    await data(await request(devices + '/remove', 'POST', { token }, member.cookie), pushDeviceResSchema)
    expect(await prisma.pushDevice.count({ where: { token } })).toBe(0)
  })
})
