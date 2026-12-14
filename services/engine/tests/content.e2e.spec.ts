import { randomBytes, randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'

import { CreateBucketCommand, GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import {
  ASSET_CREATED_EVENT,
  assetDetailSchema,
  assetSchema,
  completeUploadResSchema,
  jobSchema,
  listAssetsResSchema,
  listJobsResSchema,
  listProjectsResSchema,
  listTagsResSchema,
  projectSchema,
  signUploadPartsResSchema,
  tagSchema,
  UPLOAD_DEFAULT_PART_SIZE,
  uploadSessionSchema,
  uploadStatusResSchema
} from '@libs/asset-contract'
import { prisma } from '@libs/pg-dao'
import { PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'
import { createIdentity, createOrganization, responseCookie } from '@libs/testing-server'

import { createEngineApplication } from '~/application'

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
      region: process.env['STORAGE_REGION'],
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
        tagIds: [tag.id]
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
      source: 'upload',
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
        source: 'upload',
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

    // Deleting removes rows and the stored object.
    expect((await request(assetRoute, 'DELETE')).status).toBe(200)
    expect(await prisma.asset.findUnique({ where: { id: done.asset.id } })).toBeNull()
    expect(await prisma.assetVersion.count({ where: { assetId: done.asset.id } })).toBe(0)
    await expect(
      storage.send(new HeadObjectCommand({ Bucket: bucket, Key: row.versions[0].storageKey }))
    ).rejects.toMatchObject({ $metadata: { httpStatusCode: 404 } })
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
})
