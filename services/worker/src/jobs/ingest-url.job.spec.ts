import type { PublicFetch } from './ingest-image.job'
import type { JobDispatcher } from './job-dispatch'
import type { JobRow } from './job.store'
import type { ObjectStorage } from './object-storage'
import type { PrismaService } from '@libs/pg-dao'

import { describe, expect, it, vi } from 'vitest'

import { INGEST_IMAGE_MAX_BYTES, WEB_CLIP_MAX_BYTES } from '@libs/asset-contract'

import { ingestedIds } from './ingest-image.job'
import { decodePage, IngestUrlJob, pageFilename } from './ingest-url.job'
import { isWebClip } from './ingest-web.job'
import { PermanentJobError, TransientJobError } from './job.error'
import { PublicFetchError } from './public-fetch'

vi.mock('@libs/pg-dao', () => ({ PrismaService: class {}, Prisma: {} }))
vi.mock('@libs/mongo-dao', () => ({ DocContentDao: class {} }))

const ORG = 'org-1'
const JOB = '00000000-0000-4000-8000-0000000000aa'
const PROJECT = '00000000-0000-4000-8000-0000000000a1'
const TAG = '00000000-0000-4000-8000-0000000000b1'
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')
const PAGE = Buffer.from(
  '<!doctype html><html><head><title>Harbor</title></head><body><p>Boats leave.</p></body></html>'
)
const LINK = 'https://www.blog.example.com/posts/harbor?utm=1'
const job: JobRow = {
  id: JOB,
  organizationId: ORG,
  userId: 'user-1',
  type: 'ingest.url',
  status: 'running',
  progress: 0,
  assetId: null,
  error: null,
  attempts: 1,
  updatedAt: new Date()
}

function harness() {
  const state = {
    input: { url: LINK, sourceTitle: 'Harbor at dawn', projectId: PROJECT, tagIds: [TAG] } as unknown,
    projects: [PROJECT],
    tags: [TAG]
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
  const storage = { put: vi.fn<(key: string, bytes: Buffer, type: string) => Promise<void>>(async () => undefined) }
  const dispatcher = { followUp: vi.fn(async () => 'job-2') }
  const fetchPublic = vi.fn<PublicFetch>(async () => ({
    bytes: PAGE,
    contentType: 'text/html',
    charset: 'utf-8',
    url: 'https://blog.example.com/posts/harbor'
  }))
  const handler = new IngestUrlJob(
    prisma as unknown as PrismaService,
    storage as unknown as ObjectStorage,
    dispatcher as unknown as JobDispatcher,
    fetchPublic
  )
  const report = vi.fn<(progress: number) => Promise<void>>(async () => undefined)
  return { handler, state, prisma, storage, dispatcher, fetchPublic, report }
}

const failure = async (h: ReturnType<typeof harness>) => h.handler.run(job, h.report).catch((error: unknown) => error)

describe('@m1.4 C-3.2 IngestUrlJob', () => {
  it('stores a shared page as a snapshot the document job will read, filed where the person chose', async () => {
    const h = harness()
    const { assetId, versionId } = ingestedIds(JOB)
    await h.handler.run(job, h.report)

    const [address, options] = h.fetchPublic.mock.calls[0] ?? []
    expect(address).toBe(LINK)
    expect(options).toMatchObject({ maxBytes: INGEST_IMAGE_MAX_BYTES, timeoutMs: 30_000 })
    expect(options?.accept).toMatch(/^text\/html/)
    // The guard against private addresses is never switched off.
    expect(options).not.toHaveProperty('allowAddress')
    expect(options?.accepts('text/html')).toBe(true)
    expect(options?.accepts('application/xhtml+xml')).toBe(true)
    expect(options?.accepts('image/jpeg')).toBe(true)
    expect(options?.accepts('application/pdf')).toBe(false)
    expect(options?.accepts('video/mp4')).toBe(false)

    const key = `org/${ORG}/asset/${assetId}/${versionId}/blog.example.com.html`
    expect(h.storage.put).toHaveBeenCalledWith(key, PAGE, 'text/html; charset=utf-8')
    const owner = { organizationId: ORG, userId: 'user-1' }
    const created = h.prisma.asset.create.mock.calls[0]?.[0] as { data: { source: string; mime: string } }
    expect(created).toEqual({
      data: {
        id: assetId,
        ...owner,
        type: 'doc',
        title: 'Harbor at dawn',
        source: 'share',
        // Where the link led after redirects.
        sourceUrl: 'https://blog.example.com/posts/harbor',
        sourceTitle: 'Harbor at dawn',
        projectId: PROJECT,
        status: 'processing',
        mime: 'text/html',
        sizeBytes: BigInt(PAGE.length)
      }
    })
    // The asset is exactly what the document job accepts.
    expect(isWebClip(created.data)).toBe(true)
    expect(h.prisma.assetTag.createMany).toHaveBeenCalledWith({ data: [{ assetId, tagId: TAG, ...owner }] })
    expect(h.prisma.assetVersion.create).toHaveBeenCalledWith({
      data: {
        id: versionId,
        assetId,
        ...owner,
        kind: 'original',
        storageKey: key,
        mime: 'text/html',
        sizeBytes: BigInt(PAGE.length)
      }
    })
    expect(h.prisma.job.updateMany).toHaveBeenCalledWith({ where: { id: JOB, organizationId: ORG }, data: { assetId } })
    expect(h.prisma.$transaction).toHaveBeenCalledTimes(1)
    expect(h.dispatcher.followUp).toHaveBeenCalledWith(job, assetId, 'media.extract-metadata')
  })

  it('names an untitled link after its site, and leaves out a project or tag deleted meanwhile', async () => {
    const h = harness()
    h.state.input = { url: LINK, sourceTitle: null, projectId: PROJECT, tagIds: [TAG] }
    h.state.projects = []
    h.state.tags = []
    await h.handler.run(job, h.report)

    expect(h.prisma.asset.create.mock.calls[0]?.[0]).toMatchObject({
      data: { title: 'blog.example.com', sourceTitle: null, projectId: null }
    })
    expect(h.prisma.assetTag.createMany).toHaveBeenCalledWith({ data: [] })
  })

  it('stores a page that is not UTF-8 as readable text', async () => {
    const h = harness()
    // "港口" in GBK, on a page whose server names the character set.
    const gbk = Buffer.concat([
      Buffer.from('<html><body><p>'),
      Buffer.from('b8dbbfda', 'hex'),
      Buffer.from('</p></body></html>')
    ])
    h.fetchPublic.mockResolvedValueOnce({ bytes: gbk, contentType: 'text/html', charset: 'gbk', url: LINK })
    await h.handler.run(job, h.report)

    const stored = h.storage.put.mock.calls[0]?.[1]
    expect(stored?.toString('utf8')).toBe('<html><body><p>港口</p></body></html>')
    expect(h.prisma.asset.create.mock.calls[0]?.[0]).toMatchObject({
      data: { sizeBytes: BigInt(stored?.length ?? 0) }
    })
  })

  it('adds a link that leads straight to an image as an image', async () => {
    const h = harness()
    h.state.input = { url: 'https://images.example.com/photos/Harbor%20at%20dawn.jpeg', sourceTitle: null }
    h.fetchPublic.mockResolvedValueOnce({
      bytes: PNG,
      contentType: 'image/png',
      url: 'https://images.example.com/photos/Harbor%20at%20dawn.jpeg'
    })
    const { assetId, versionId } = ingestedIds(JOB)
    await h.handler.run(job, h.report)

    expect(h.storage.put).toHaveBeenCalledWith(
      `org/${ORG}/asset/${assetId}/${versionId}/Harbor at dawn.png`,
      PNG,
      'image/png'
    )
    expect(h.prisma.asset.create.mock.calls[0]?.[0]).toMatchObject({
      data: {
        type: 'image',
        title: 'Harbor at dawn',
        source: 'share',
        mime: 'image/png',
        sizeBytes: BigInt(PNG.length)
      }
    })
    expect(h.dispatcher.followUp).toHaveBeenCalledWith(job, assetId, 'media.extract-metadata')
  })

  it('@m1.4 A10 does not fetch or store again when it is delivered twice', async () => {
    const h = harness()
    const { assetId } = ingestedIds(JOB)
    // The first delivery made the asset; the second sees it on the job row.
    await h.handler.run({ ...job, assetId }, h.report)

    expect(h.fetchPublic).not.toHaveBeenCalled()
    expect(h.storage.put).not.toHaveBeenCalled()
    expect(h.prisma.asset.create).not.toHaveBeenCalled()
    // The follow-up is asked for again; the dispatcher queues it at most once per asset.
    expect(h.dispatcher.followUp).toHaveBeenCalledWith(
      expect.objectContaining({ id: JOB }),
      assetId,
      'media.extract-metadata'
    )
  })

  it('writes the same object and rows when a first attempt stopped half way', async () => {
    const first = harness()
    const second = harness()
    await first.handler.run(job, first.report)
    await second.handler.run(job, second.report)

    expect(second.storage.put.mock.calls[0]?.[0]).toBe(first.storage.put.mock.calls[0]?.[0])
    expect(second.prisma.asset.create.mock.calls[0]).toEqual(first.prisma.asset.create.mock.calls[0])
  })

  it('refuses a page too large to turn into a document, and stores nothing', async () => {
    const h = harness()
    h.fetchPublic.mockResolvedValueOnce({
      bytes: Buffer.alloc(WEB_CLIP_MAX_BYTES + 1),
      contentType: 'text/html',
      url: LINK
    })
    const error = await failure(h)

    expect(error).toBeInstanceOf(PermanentJobError)
    expect(error).toMatchObject({ code: 'url_too_large' })
    expect(h.storage.put).not.toHaveBeenCalled()
    expect(h.prisma.asset.create).not.toHaveBeenCalled()
  })

  it.each([
    ['fetch_not_image', false, PermanentJobError, 'url_unsupported'],
    ['fetch_too_large', false, PermanentJobError, 'url_too_large'],
    ['fetch_blocked', false, PermanentJobError, 'fetch_blocked'],
    ['fetch_redirects', false, PermanentJobError, 'url_failed'],
    ['fetch_refused', false, PermanentJobError, 'url_failed'],
    ['fetch_refused', true, TransientJobError, 'url_failed'],
    ['fetch_unreachable', true, TransientJobError, 'url_failed']
  ] as const)('reports %s (retry %s) in terms of the link', async (code, retry, kind, expected) => {
    const h = harness()
    h.fetchPublic.mockRejectedValueOnce(new PublicFetchError(code, 'nope', retry))
    const error = await failure(h)

    expect(error).toBeInstanceOf(kind)
    expect(error).toMatchObject({ code: expected })
    expect(h.storage.put).not.toHaveBeenCalled()
    expect(h.dispatcher.followUp).not.toHaveBeenCalled()
  })

  it('fails for good when the job does not say what to collect', async () => {
    const h = harness()
    h.state.input = { url: 'ftp://example.com/a', sourceTitle: null }
    const error = await failure(h)

    expect(error).toBeInstanceOf(PermanentJobError)
    expect(error).toMatchObject({ code: 'invalid_input' })
    expect(h.fetchPublic).not.toHaveBeenCalled()
  })
})

describe('@m1.4 C-3.2 reading a fetched page', () => {
  const gbk = (text: string) => Buffer.concat([Buffer.from(text), Buffer.from('b8dbbfda', 'hex')])

  it('uses the character set the server named', () => {
    expect(decodePage(gbk('<p>'), 'gbk')).toBe('<p>港口')
  })

  it("falls back to the page's own declaration, in either form", () => {
    expect(decodePage(gbk('<meta charset="gb2312"><p>'), null)).toBe('<meta charset="gb2312"><p>港口')
    const old = '<meta http-equiv="Content-Type" content="text/html; charset=gbk"><p>'
    expect(decodePage(gbk(old), undefined)).toBe(`${old}港口`)
  })

  it('reads the page as UTF-8 when nothing is named or the name is unknown', () => {
    expect(decodePage(Buffer.from('<p>港口</p>'), null)).toBe('<p>港口</p>')
    expect(decodePage(Buffer.from('<p>港口</p>'), 'not-a-charset')).toBe('<p>港口</p>')
  })

  it('names the stored page after its site', () => {
    expect(pageFilename('https://www.example.com/a/b?c=1')).toBe('example.com.html')
    expect(pageFilename('https://xn--fiq228c.example/a')).toBe('xn--fiq228c.example.html')
    expect(pageFilename('not a url')).toBe('page.html')
  })
})
