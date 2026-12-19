import type { PublicFetch } from './ingest-image.job'
import type { JobDispatcher } from './job-dispatch'
import type { JobRow } from './job.store'
import type { ObjectStorage } from './object-storage'
import type { PrismaService } from '@libs/pg-dao'

import { describe, expect, it, vi } from 'vitest'

import { INGEST_IMAGE_MAX_BYTES } from '@libs/asset-contract'

import { ingestedFilename, ingestedIds, IngestImageJob } from './ingest-image.job'
import { PermanentJobError, TransientJobError } from './job.error'
import { PublicFetchError } from './public-fetch'

vi.mock('@libs/pg-dao', () => ({ PrismaService: class {} }))

const ORG = 'org-1'
const JOB = '00000000-0000-4000-8000-0000000000aa'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')
const job: JobRow = {
  id: JOB,
  organizationId: ORG,
  userId: 'user-1',
  type: 'ingest.image',
  status: 'running',
  progress: 0,
  assetId: null,
  error: null,
  attempts: 1,
  updatedAt: new Date()
}

function harness() {
  const state = {
    input: {
      url: 'https://images.example.com/photos/Harbor%20at%20dawn.jpeg?w=1200',
      sourceUrl: 'https://example.com/gallery',
      sourceTitle: 'Gallery'
    } as unknown,
    projects: [] as string[],
    tags: [] as string[]
  }
  const prisma = {
    job: {
      findFirst: vi.fn(async () => ({ input: state.input })),
      updateMany: vi.fn((args: unknown) => ({ op: 'job.updateMany', args }))
    },
    asset: { create: vi.fn((args: unknown) => ({ op: 'asset.create', args })) },
    assetVersion: { create: vi.fn((args: unknown) => ({ op: 'assetVersion.create', args })) },
    assetTag: { createMany: vi.fn((args: unknown) => ({ op: 'assetTag.createMany', args })) },
    project: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
        state.projects.includes(where.id) ? { id: where.id } : null
      )
    },
    tag: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.filter(id => state.tags.includes(id)).map(id => ({ id }))
      )
    },
    $transaction: vi.fn(async (operations: unknown[]) => operations)
  }
  const storage = { put: vi.fn(async () => undefined) }
  const dispatcher = { followUp: vi.fn(async () => 'job-2') }
  const fetchPublic = vi.fn<PublicFetch>(async address => ({ bytes: PNG, contentType: 'image/png', url: address }))
  const handler = new IngestImageJob(
    prisma as unknown as PrismaService,
    storage as unknown as ObjectStorage,
    dispatcher as unknown as JobDispatcher,
    fetchPublic
  )
  const report = vi.fn<(progress: number) => Promise<void>>(async () => undefined)
  return { handler, state, prisma, storage, dispatcher, fetchPublic, report }
}

describe('@m1.3 C-1.1 IngestImageJob', () => {
  it('downloads the image, stores it and adds it to the library like an upload', async () => {
    const h = harness()
    const { assetId, versionId } = ingestedIds(JOB)
    await h.handler.run(job, h.report)

    expect(h.prisma.job.findFirst).toHaveBeenCalledWith({
      where: { id: JOB, organizationId: ORG },
      select: { input: true }
    })
    const [address, options] = h.fetchPublic.mock.calls[0] ?? []
    expect(address).toBe('https://images.example.com/photos/Harbor%20at%20dawn.jpeg?w=1200')
    expect(options).toMatchObject({
      maxBytes: INGEST_IMAGE_MAX_BYTES,
      timeoutMs: 30_000,
      referer: 'https://example.com/gallery'
    })
    // The job never widens what may be connected to.
    expect(options).not.toHaveProperty('allowAddress')
    expect([options?.accepts('image/png'), options?.accepts('text/html'), options?.accepts('video/mp4')]).toEqual([
      true,
      false,
      false
    ])

    const storageKey = `org/${ORG}/asset/${assetId}/${versionId}/Harbor at dawn.png`
    expect(h.storage.put).toHaveBeenCalledWith(storageKey, PNG, 'image/png')
    expect(h.prisma.$transaction).toHaveBeenCalledTimes(1)
    expect(h.prisma.asset.create).toHaveBeenCalledWith({
      data: {
        id: assetId,
        organizationId: ORG,
        userId: 'user-1',
        type: 'image',
        title: 'Harbor at dawn',
        source: 'extension',
        sourceUrl: 'https://example.com/gallery',
        sourceTitle: 'Gallery',
        projectId: null,
        status: 'processing',
        mime: 'image/png',
        sizeBytes: BigInt(PNG.length)
      }
    })
    expect(h.prisma.assetVersion.create).toHaveBeenCalledWith({
      data: {
        id: versionId,
        assetId,
        organizationId: ORG,
        userId: 'user-1',
        kind: 'original',
        storageKey,
        mime: 'image/png',
        sizeBytes: BigInt(PNG.length)
      }
    })
    expect(h.prisma.job.updateMany).toHaveBeenCalledWith({ where: { id: JOB, organizationId: ORG }, data: { assetId } })
    expect(h.dispatcher.followUp).toHaveBeenCalledWith(job, assetId, 'media.extract-metadata')
    expect(h.report.mock.calls.map(call => call[0])).toEqual([50, 80])
    // The file is in storage before any row points at it.
    expect(h.storage.put.mock.invocationCallOrder[0]).toBeLessThan(
      h.prisma.$transaction.mock.invocationCallOrder[0] ?? 0
    )
  })

  it('@m1.3 A11 does not download or create anything again once the job has its asset', async () => {
    const h = harness()
    const { assetId } = ingestedIds(JOB)
    await h.handler.run({ ...job, assetId }, h.report)

    expect(h.fetchPublic).not.toHaveBeenCalled()
    expect(h.storage.put).not.toHaveBeenCalled()
    expect(h.prisma.$transaction).not.toHaveBeenCalled()
    // The ingest job may not have been queued by the earlier attempt; followUp queues it at most once.
    expect(h.dispatcher.followUp).toHaveBeenCalledWith(
      expect.objectContaining({ id: JOB }),
      assetId,
      'media.extract-metadata'
    )
  })

  it('@m1.3 A11 writes the same object and the same rows on a second attempt', async () => {
    const first = harness()
    const second = harness()
    await first.handler.run(job, first.report)
    await second.handler.run({ ...job, attempts: 2 }, second.report)

    expect(second.storage.put.mock.calls[0]).toEqual(first.storage.put.mock.calls[0])
    expect(second.prisma.asset.create.mock.calls[0]).toEqual(first.prisma.asset.create.mock.calls[0])
  })

  it('fails for good when the job does not say what to fetch', async () => {
    const h = harness()
    for (const input of [null, {}, { url: 'ftp://example.com/a.png', sourceUrl: null, sourceTitle: null }]) {
      h.state.input = input
      await expect(h.handler.run(job, h.report)).rejects.toMatchObject({ code: 'invalid_input' })
    }
    expect(h.fetchPublic).not.toHaveBeenCalled()
  })

  it.each([
    ['fetch_blocked', false],
    ['fetch_not_image', false],
    ['fetch_too_large', false],
    ['fetch_redirects', false],
    ['fetch_refused', false],
    ['fetch_refused', true],
    ['fetch_unreachable', true]
  ] as const)('reports %s (retry %s) under its own code', async (code, retry) => {
    const h = harness()
    h.fetchPublic.mockRejectedValueOnce(new PublicFetchError(code, 'why', retry))
    const error: unknown = await h.handler.run(job, h.report).catch((thrown: unknown) => thrown)

    expect(error).toBeInstanceOf(retry ? TransientJobError : PermanentJobError)
    expect(error).toMatchObject({ code, message: 'why' })
    expect(h.storage.put).not.toHaveBeenCalled()
    expect(h.prisma.$transaction).not.toHaveBeenCalled()
    expect(h.dispatcher.followUp).not.toHaveBeenCalled()
  })

  it('lets an unexpected failure through unchanged and leaves no rows when storage fails', async () => {
    const crashed = harness()
    crashed.fetchPublic.mockRejectedValueOnce(new TypeError('boom'))
    await expect(crashed.handler.run(job, crashed.report)).rejects.toBeInstanceOf(TypeError)

    const offline = harness()
    offline.storage.put.mockRejectedValueOnce(new Error('storage down'))
    await expect(offline.handler.run(job, offline.report)).rejects.toThrow('storage down')
    expect(offline.prisma.$transaction).not.toHaveBeenCalled()
  })
})

describe('@m1.3 C-1.1 naming a fetched image', () => {
  it.each([
    ['https://example.com/a/b/photo.JPG', 'image/jpeg', 'photo.jpg'],
    ['https://example.com/photo.php?id=3', 'image/webp', 'photo.webp'],
    ['https://example.com/%E6%B8%AF%E5%8F%A3.png', 'image/png', '港口.png'],
    ['https://example.com/', 'image/png', 'image.png'],
    ['https://example.com/..%2F..%2Fetc%2Fpasswd', 'image/gif', '....etcpasswd.gif'],
    ['https://example.com/%E0%A4%A', 'image/png', 'image.png'],
    ['https://example.com/x', 'image/x-unknown', 'x.img'],
    ['not an address', 'image/png', 'image.png']
  ])('%s as %s is %s', (address, mime, expected) => {
    expect(ingestedFilename(address, mime)).toBe(expected)
  })

  it('never lets a path separator into the name and keeps it short', () => {
    const name = ingestedFilename(`https://example.com/${'a'.repeat(400)}%2Fb%5Cc.png`, 'image/png')
    expect(name).not.toMatch(/[/\\]/)
    expect(name.length).toBeLessThanOrEqual(124)
  })

  it('derives stable, distinct UUIDs from the job id', () => {
    const ids = ingestedIds(JOB)
    expect(ids).toEqual(ingestedIds(JOB))
    expect(ids.assetId).toMatch(UUID)
    expect(ids.versionId).toMatch(UUID)
    expect(ids.assetId).not.toBe(ids.versionId)
    expect(ingestedIds('00000000-0000-4000-8000-0000000000ab').assetId).not.toBe(ids.assetId)
  })
})

describe('@m1.3 C-1.5 IngestImageJob filing', () => {
  const PROJECT = '00000000-0000-4000-8000-0000000000a1'
  const GONE_PROJECT = '00000000-0000-4000-8000-0000000000a2'
  const TAG = '00000000-0000-4000-8000-0000000000b1'
  const GONE_TAG = '00000000-0000-4000-8000-0000000000b2'

  it("files the image in the chosen project and tags, looked up inside the job's organization", async () => {
    const h = harness()
    h.state.input = { ...(h.state.input as object), projectId: PROJECT, tagIds: [TAG] }
    h.state.projects = [PROJECT]
    h.state.tags = [TAG]
    await h.handler.run(job, h.report)

    expect(h.prisma.project.findFirst).toHaveBeenCalledWith({
      where: { id: PROJECT, organizationId: ORG },
      select: { id: true }
    })
    expect(h.prisma.tag.findMany).toHaveBeenCalledWith({
      where: { id: { in: [TAG] }, organizationId: ORG },
      select: { id: true }
    })
    expect(h.prisma.asset.create).toHaveBeenCalledWith({ data: expect.objectContaining({ projectId: PROJECT }) })
    expect(h.prisma.assetTag.createMany).toHaveBeenCalledWith({
      data: [{ assetId: ingestedIds(JOB).assetId, tagId: TAG, organizationId: ORG, userId: 'user-1' }]
    })
  })

  it('leaves out a project or tag that was deleted while the job waited, and still saves the image', async () => {
    const h = harness()
    h.state.input = { ...(h.state.input as object), projectId: GONE_PROJECT, tagIds: [TAG, GONE_TAG] }
    h.state.tags = [TAG]
    await h.handler.run(job, h.report)

    expect(h.prisma.asset.create).toHaveBeenCalledWith({ data: expect.objectContaining({ projectId: null }) })
    expect(h.prisma.assetTag.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ tagId: TAG })]
    })
  })

  it('files nothing for a job queued before filing was offered', async () => {
    const h = harness()
    await h.handler.run(job, h.report)
    expect(h.prisma.project.findFirst).not.toHaveBeenCalled()
    expect(h.prisma.tag.findMany).not.toHaveBeenCalled()
    expect(h.prisma.assetTag.createMany).toHaveBeenCalledWith({ data: [] })
  })
})
