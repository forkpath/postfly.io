import type { PublicFetch } from './ingest-image.job'
import type { JobDispatcher } from './job-dispatch'
import type { JobRow } from './job.store'
import type { ObjectStorage } from './object-storage'
import type { AmqpConnection } from '@golevelup/nestjs-rabbitmq'
import type { DocContentDao } from '@libs/mongo-dao'
import type { PrismaService } from '@libs/pg-dao'

import { describe, expect, it, vi } from 'vitest'

import { DOC_MIME, WEB_CLIP_MAX_BYTES, WEB_CLIP_META_NAME } from '@libs/asset-contract'
import { docStateToJson } from '@libs/doc-schema'
import { CLIP_META_NAME } from '@libs/doc-schema/server'
import { Prisma } from '@libs/pg-dao'
import { PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'

import { ingestedIds } from './ingest-image.job'
import { IngestWebJob, isWebClip } from './ingest-web.job'
import { PublicFetchError } from './public-fetch'

vi.mock('@libs/pg-dao', () => ({
  PrismaService: class {},
  Prisma: {
    PrismaClientKnownRequestError: class extends Error {
      code = 'P2002'
    }
  }
}))
vi.mock('@libs/mongo-dao', () => ({ DocContentDao: class {} }))

const ORG = 'org-1'
const JOB = '00000000-0000-4000-8000-0000000000aa'
const ASSET = '00000000-0000-4000-8000-000000000001'
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')
const job: JobRow = {
  id: JOB,
  organizationId: ORG,
  userId: 'user-1',
  type: 'ingest.web',
  status: 'running',
  progress: 0,
  assetId: ASSET,
  error: null,
  attempts: 1,
  updatedAt: new Date()
}
const SNAPSHOT =
  `<!doctype html><html><head><meta name="${WEB_CLIP_META_NAME}" content="selection"><title>T</title></head><body>` +
  `<h2>Harbor</h2><p>Boats <script>steal()</script>leave.</p><img src="https://cdn.example.test/a.png" alt="A">` +
  `<img src="https://cdn.example.test/gone.png"><img src="data:image/png;base64,${PNG.toString('base64')}">` +
  `</body></html>`

function harness() {
  const state = {
    asset: {
      id: ASSET,
      userId: 'user-9',
      title: 'harbor',
      mime: 'text/html',
      source: 'extension',
      sourceUrl: 'https://blog.example.test/post',
      sourceTitle: ' Harbor at dawn ',
      projectId: '00000000-0000-4000-8000-0000000000a1',
      doc: null as { assetId: string } | null,
      versions: [{ storageKey: `org/${ORG}/asset/${ASSET}/v1/harbor.html` }]
    } as Record<string, unknown> | null,
    snapshot: Buffer.from(SNAPSHOT) as Buffer | null,
    existingImages: new Set<string>(),
    stored: null as { docId: string; organizationId: string; state: Uint8Array } | null
  }
  const prisma = {
    asset: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === ASSET ? state.asset : state.existingImages.has(where.id) ? { id: where.id } : null
      ),
      create: vi.fn((args: unknown) => args),
      updateMany: vi.fn((args: unknown) => args)
    },
    assetVersion: { create: vi.fn((args: unknown) => args) },
    doc: { create: vi.fn((args: unknown) => args) },
    $transaction: vi.fn(async (operations: unknown[]) => operations)
  }
  const storage = { read: vi.fn(async () => state.snapshot), put: vi.fn(async () => undefined) }
  const contents = {
    store: vi.fn(async (input: { docId: string; organizationId: string; state: Uint8Array }) => {
      state.stored = input
      return 1
    })
  }
  const dispatcher = { followUp: vi.fn(async () => 'job-2') }
  const amqp = { publish: vi.fn(async () => true) }
  const fetchPublic = vi.fn<PublicFetch>(async address => {
    if (address.endsWith('gone.png')) throw new PublicFetchError('fetch_refused', 'HTTP 404', false)
    return { bytes: PNG, contentType: 'image/png', url: address }
  })
  const handler = new IngestWebJob(
    prisma as unknown as PrismaService,
    storage as unknown as ObjectStorage,
    contents as unknown as DocContentDao,
    dispatcher as unknown as JobDispatcher,
    amqp as unknown as AmqpConnection,
    fetchPublic
  )
  const report = vi.fn<(progress: number) => Promise<void>>(async () => undefined)
  return { handler, state, prisma, storage, contents, dispatcher, amqp, fetchPublic, report }
}

const imageId = (index: number) => ingestedIds(`${JOB}:image:${index}`)

describe('@m1.3 C-1.3 IngestWebJob', () => {
  it('uses the same marker as the reader and the extension', () => {
    expect(CLIP_META_NAME).toBe(WEB_CLIP_META_NAME)
    expect(isWebClip({ source: 'extension', mime: 'text/html; charset=utf-8' })).toBe(true)
    // An HTML file someone uploaded by hand stays a file.
    expect(isWebClip({ source: 'upload', mime: 'text/html' })).toBe(false)
    expect(isWebClip({ source: 'extension', mime: 'image/png' })).toBe(false)
    // @m1.4 C-3.2: a page fetched for a link shared from a phone is read the same way.
    expect(isWebClip({ source: 'share', mime: 'text/html' })).toBe(true)
    expect(isWebClip({ source: 'capture', mime: 'text/html' })).toBe(false)
  })

  it('@m1.4 C-3.2 makes a page shared from a phone a document too, and files its pictures as shared', async () => {
    const h = harness()
    h.state.asset = { ...h.state.asset, source: 'share' }
    await h.handler.run(job, h.report)

    expect(h.state.stored).toMatchObject({ docId: ASSET, organizationId: ORG })
    expect(h.prisma.doc.create).toHaveBeenCalledTimes(1)
    const pictures = h.prisma.asset.create.mock.calls.map(([args]) => (args as { data: { source: string } }).data)
    expect(pictures.map(picture => picture.source)).toEqual(['share', 'share'])
  })

  it('makes the clipped page a document, with its images saved as assets and embedded', async () => {
    const h = harness()
    await h.handler.run(job, h.report)

    expect(h.storage.read).toHaveBeenCalledWith(`org/${ORG}/asset/${ASSET}/v1/harbor.html`, WEB_CLIP_MAX_BYTES)
    // Two images could be had (one from the web, one carried inline); the one that is gone is left out.
    expect(h.fetchPublic).toHaveBeenCalledTimes(2)
    expect(h.fetchPublic.mock.calls[0]?.[1]).toMatchObject({ referer: 'https://blog.example.test/post' })
    expect(h.fetchPublic.mock.calls[0]?.[1]).not.toHaveProperty('allowAddress')
    expect(h.storage.put).toHaveBeenCalledTimes(2)
    const first = imageId(0)
    expect(h.storage.put).toHaveBeenCalledWith(
      `org/${ORG}/asset/${first.assetId}/${first.versionId}/a.png`,
      PNG,
      'image/png'
    )
    expect(h.prisma.asset.create).toHaveBeenCalledWith({
      data: {
        id: first.assetId,
        organizationId: ORG,
        userId: 'user-9',
        type: 'image',
        title: 'A',
        source: 'extension',
        sourceUrl: 'https://blog.example.test/post',
        sourceTitle: ' Harbor at dawn ',
        projectId: '00000000-0000-4000-8000-0000000000a1',
        status: 'processing',
        mime: 'image/png',
        sizeBytes: BigInt(PNG.length)
      }
    })
    expect(h.dispatcher.followUp.mock.calls).toEqual([
      [job, first.assetId, 'media.extract-metadata'],
      [job, imageId(2).assetId, 'media.extract-metadata']
    ])

    // The stored text: structure kept, script gone, embeds where the images stood.
    expect(h.state.stored).toMatchObject({ docId: ASSET, organizationId: ORG })
    const json = docStateToJson(h.state.stored?.state ?? new Uint8Array())
    expect(json.content?.map(node => node.type)).toEqual(['heading', 'paragraph', 'assetEmbed', 'assetEmbed'])
    expect(json.content?.[2]?.attrs).toEqual({ assetId: first.assetId, title: 'A' })
    expect(json.content?.[3]?.attrs).toMatchObject({ assetId: imageId(2).assetId })
    expect(JSON.stringify(json)).not.toContain('steal')

    // The document belongs to the person who clipped it, and the asset becomes a document with the page's title.
    expect(h.prisma.doc.create).toHaveBeenCalledWith({
      data: {
        assetId: ASSET,
        organizationId: ORG,
        members: { create: { organizationId: ORG, userId: 'user-9', role: 'owner' } }
      }
    })
    expect(h.prisma.asset.updateMany).toHaveBeenCalledWith({
      where: { id: ASSET, organizationId: ORG },
      data: { mime: DOC_MIME, title: 'Harbor at dawn' }
    })
    // Text first, then the rows, then the indexer is told.
    const order = [h.contents.store, h.prisma.doc.create, h.amqp.publish].map(mock => mock.mock.invocationCallOrder[0])
    expect(order).toEqual([...order].sort((a, b) => (a ?? 0) - (b ?? 0)))
    expect(h.amqp.publish).toHaveBeenCalledWith(
      PLATFORM_EVENT_EXCHANGE,
      'doc.changed',
      expect.objectContaining({
        type: 'doc.changed',
        actor: { userId: 'user-1', organizationId: ORG },
        payload: { docId: ASSET }
      }),
      expect.objectContaining({ persistent: true })
    )
  })

  it('@m1.3 A11 does nothing again for a clip that is already a document, except telling the indexer', async () => {
    const h = harness()
    if (h.state.asset) h.state.asset['doc'] = { assetId: ASSET }
    await h.handler.run(job, h.report)

    expect(h.storage.read).not.toHaveBeenCalled()
    expect(h.fetchPublic).not.toHaveBeenCalled()
    expect(h.contents.store).not.toHaveBeenCalled()
    expect(h.prisma.$transaction).not.toHaveBeenCalled()
    expect(h.amqp.publish).toHaveBeenCalledTimes(1)
  })

  it('@m1.3 A11 reuses the images an earlier attempt already saved', async () => {
    const h = harness()
    h.state.existingImages.add(imageId(0).assetId)
    await h.handler.run(job, h.report)

    expect(h.fetchPublic).not.toHaveBeenCalledWith('https://cdn.example.test/a.png', expect.anything())
    expect(h.prisma.asset.create).toHaveBeenCalledTimes(1)
    const json = docStateToJson(h.state.stored?.state ?? new Uint8Array())
    expect(json.content?.[2]?.attrs).toMatchObject({ assetId: imageId(0).assetId })
  })

  it('accepts that an overlapping attempt made the document first', async () => {
    const h = harness()
    h.prisma.$transaction.mockImplementation(async (operations: unknown[]) => {
      if (operations.length === 2 && h.prisma.doc.create.mock.calls.length > 0) {
        throw new (Prisma.PrismaClientKnownRequestError as unknown as new () => Error)()
      }
      return operations
    })
    await expect(h.handler.run(job, h.report)).resolves.toBeUndefined()
    expect(h.amqp.publish).toHaveBeenCalledTimes(1)
  })

  it('fails for good, leaving the uploaded file as it is, when there is nothing to make a document from', async () => {
    const missing = harness()
    missing.state.asset = null
    await expect(missing.handler.run(job, missing.report)).rejects.toMatchObject({ code: 'asset_missing' })
    await expect(missing.handler.run({ ...job, assetId: null }, missing.report)).rejects.toMatchObject({
      code: 'asset_missing'
    })

    const large = harness()
    large.state.snapshot = null
    await expect(large.handler.run(job, large.report)).rejects.toMatchObject({ code: 'clip_too_large' })

    const other = harness()
    if (other.state.asset) other.state.asset['source'] = 'upload'
    await expect(other.handler.run(job, other.report)).rejects.toMatchObject({ code: 'clip_unreadable' })

    for (const h of [missing, large, other]) {
      expect(h.contents.store).not.toHaveBeenCalled()
      expect(h.prisma.doc.create).not.toHaveBeenCalled()
      expect(h.prisma.asset.updateMany).not.toHaveBeenCalled()
    }
  })

  it('lets a failure that is not about one image through, so the job is tried again', async () => {
    const h = harness()
    h.fetchPublic.mockRejectedValueOnce(new TypeError('boom'))
    await expect(h.handler.run(job, h.report)).rejects.toBeInstanceOf(TypeError)
    expect(h.contents.store).not.toHaveBeenCalled()

    const offline = harness()
    offline.amqp.publish.mockRejectedValueOnce(new Error('broker closed'))
    await expect(offline.handler.run(job, offline.report)).rejects.toThrow('broker closed')
  })

  it('leaves out an inline image that is not an image, and falls back to the file title', async () => {
    const h = harness()
    h.state.snapshot = Buffer.from(
      `<html><head><meta name="${WEB_CLIP_META_NAME}" content="selection"></head><body><p>x</p>` +
        `<img src="data:image/png;base64,"></body></html>`
    )
    if (h.state.asset) h.state.asset['sourceTitle'] = null
    await h.handler.run(job, h.report)
    expect(h.storage.put).not.toHaveBeenCalled()
    expect(h.prisma.asset.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { mime: DOC_MIME, title: 'harbor' } })
    )
  })
})
