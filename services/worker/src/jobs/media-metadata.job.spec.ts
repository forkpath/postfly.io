import type { JobDispatcher } from './job-dispatch'
import type { JobRow } from './job.store'
import type { ObjectStorage } from './object-storage'
import type { PrismaService } from '@libs/pg-dao'

import { describe, expect, it, vi } from 'vitest'

import { PermanentJobError } from './job.error'
import { MediaMetadataJob } from './media-metadata.job'
import { thumbnailArgs, thumbnailSeekSeconds } from './media-thumbnail'

vi.mock('@libs/pg-dao', () => ({ PrismaService: class {} }))

const ORG = 'org-1'
const ASSET = '00000000-0000-4000-8000-000000000001'
const EARLIER = '00000000-0000-4000-8000-000000000002'
const job: JobRow = {
  id: '00000000-0000-4000-8000-0000000000aa',
  organizationId: ORG,
  userId: 'user-1',
  type: 'media.extract-metadata',
  status: 'running',
  progress: 0,
  assetId: ASSET,
  error: null,
  attempts: 1,
  updatedAt: new Date()
}

function harness(type: 'image' | 'video' | 'audio' | 'doc' = 'image', mime = `${type}/x`) {
  const state = {
    asset: {
      id: ASSET,
      type,
      mime,
      source: 'upload',
      userId: 'user-1',
      createdAt: new Date('2026-12-17T00:00:00.000Z'),
      versions: [{ storageKey: `org/${ORG}/asset/${ASSET}/v1/file` }]
    } as object | null,
    earlier: null as { id: string } | null,
    thumbnailVersion: null as { id: string; storageKey: string } | null
  }
  const prisma = {
    asset: {
      findFirst: vi.fn(async ({ where }: { where: { contentHash?: string } }) =>
        where.contentHash === undefined ? state.asset : state.earlier
      ),
      updateMany: vi.fn(async () => ({ count: 1 }))
    },
    assetVersion: {
      findFirst: vi.fn(async () => state.thumbnailVersion),
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({}))
    }
  }
  const storage = {
    signedReadUrl: vi.fn(async (key: string) => `https://storage.test/${key}?X-Amz-Signature=secret`),
    sha256: vi.fn(async () => 'a'.repeat(64)),
    put: vi.fn(async () => undefined)
  }
  const probe = { probe: vi.fn(async () => ({ width: 64, height: 48, durationMs: type === 'image' ? null : 2000 })) }
  const thumbnailer = { thumbnail: vi.fn(async () => Buffer.from('webp')) }
  const dispatcher = { followUp: vi.fn(async () => 'job-2') }
  const handler = new MediaMetadataJob(
    prisma as unknown as PrismaService,
    storage as unknown as ObjectStorage,
    probe,
    thumbnailer,
    dispatcher as unknown as JobDispatcher
  )
  const report = vi.fn<(progress: number) => Promise<void>>(async () => undefined)
  return { handler, state, prisma, storage, probe, thumbnailer, dispatcher, report }
}

describe('@m1.1 MediaMetadataJob', () => {
  it('@m1.3 C-1.3 hands a page clipped by the extension to the job that makes it a document', async () => {
    const clip = harness('doc', 'text/html')
    Object.assign(clip.state.asset ?? {}, { source: 'extension' })
    await clip.handler.run(job, clip.report)
    expect(clip.dispatcher.followUp).toHaveBeenCalledWith(job, ASSET, 'ingest.web')

    // An HTML file uploaded by hand, and other text, stay files.
    const uploaded = harness('doc', 'text/html')
    Object.assign(uploaded.state.asset ?? {}, { source: 'upload' })
    await uploaded.handler.run(job, uploaded.report)
    const note = harness('doc', 'text/markdown')
    Object.assign(note.state.asset ?? {}, { source: 'extension' })
    await note.handler.run(job, note.report)
    expect(uploaded.dispatcher.followUp).not.toHaveBeenCalled()
    expect(note.dispatcher.followUp).not.toHaveBeenCalled()
  })

  it('probes, fingerprints, draws a thumbnail and marks the asset ready, reporting progress on the way', async () => {
    const h = harness('video')
    await h.handler.run(job, h.report)

    expect(h.report.mock.calls.map(call => call[0])).toEqual([40, 70, 90])
    expect(h.thumbnailer.thumbnail).toHaveBeenCalledWith(expect.stringContaining('/v1/file'), 'video', 2000)
    const [key, body, mime] = h.storage.put.mock.calls[0] as unknown as [string, Buffer, string]
    expect(key).toMatch(new RegExp(`^org/${ORG}/asset/${ASSET}/[0-9a-f-]{36}/thumbnail\\.webp$`))
    expect([body.toString(), mime]).toEqual(['webp', 'image/webp'])
    expect(h.prisma.assetVersion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        assetId: ASSET,
        organizationId: ORG,
        userId: 'user-1',
        kind: 'rendition',
        storageKey: key,
        mime: 'image/webp',
        sizeBytes: 4n,
        params: { role: 'thumbnail' },
        createdByJobId: job.id
      })
    })
    expect(h.prisma.asset.updateMany).toHaveBeenCalledWith({
      where: { id: ASSET, organizationId: ORG },
      data: {
        width: 64,
        height: 48,
        durationMs: 2000,
        contentHash: 'a'.repeat(64),
        duplicateOfId: null,
        status: 'ready'
      }
    })
  })

  it('P-3.2 asks for a preview once the asset is ready: always for video, for audio only when browsers cannot play it', async () => {
    const video = harness('video', 'video/quicktime')
    await video.handler.run(job, video.report)
    expect(video.dispatcher.followUp).toHaveBeenCalledWith(job, ASSET, 'media.make-preview')
    expect(video.dispatcher.followUp.mock.invocationCallOrder[0]).toBeGreaterThan(
      video.prisma.asset.updateMany.mock.invocationCallOrder[0] ?? Infinity
    )

    const aiff = harness('audio', 'audio/aiff')
    await aiff.handler.run(job, aiff.report)
    expect(aiff.dispatcher.followUp).toHaveBeenCalledTimes(1)

    for (const [type, mime] of [
      ['audio', 'audio/mpeg'],
      ['image', 'image/png'],
      ['doc', 'text/markdown']
    ] as const) {
      const h = harness(type, mime)
      await h.handler.run(job, h.report)
      expect(h.dispatcher.followUp).not.toHaveBeenCalled()
    }
  })

  it('C-2.5 points a repeated upload at the older asset with the same content', async () => {
    const h = harness()
    h.state.earlier = { id: EARLIER }
    await h.handler.run(job, h.report)

    const lookup = h.prisma.asset.findFirst.mock.calls[1][0] as { where: Record<string, unknown> }
    expect(lookup.where).toMatchObject({
      organizationId: ORG,
      contentHash: 'a'.repeat(64),
      deletedAt: null,
      id: { not: ASSET }
    })
    expect(h.prisma.asset.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ duplicateOfId: EARLIER }) })
    )
  })

  it('fingerprints text but neither probes it nor draws a thumbnail', async () => {
    const h = harness('doc')
    await h.handler.run(job, h.report)

    expect(h.probe.probe).not.toHaveBeenCalled()
    expect(h.thumbnailer.thumbnail).not.toHaveBeenCalled()
    expect(h.storage.sha256).toHaveBeenCalledTimes(1)
    expect(h.prisma.asset.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ width: null, height: null, durationMs: null, status: 'ready' })
      })
    )
  })

  it('still finishes when no thumbnail can be drawn, and never stores the signed URL', async () => {
    const h = harness()
    h.thumbnailer.thumbnail.mockRejectedValueOnce(new Error('ffmpeg failed'))
    await h.handler.run(job, h.report)

    expect(h.storage.put).not.toHaveBeenCalled()
    expect(h.prisma.assetVersion.create).not.toHaveBeenCalled()
    expect(h.prisma.asset.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'ready' }) })
    )
    expect(JSON.stringify(h.prisma.asset.updateMany.mock.calls)).not.toContain('X-Amz')
  })

  it('overwrites the thumbnail of an earlier attempt instead of adding a second one', async () => {
    const h = harness()
    h.state.thumbnailVersion = { id: 'version-1', storageKey: 'org/org-1/asset/a/version-1/thumbnail.webp' }
    await h.handler.run(job, h.report)

    expect(h.storage.put).toHaveBeenCalledWith(
      'org/org-1/asset/a/version-1/thumbnail.webp',
      expect.any(Buffer),
      'image/webp'
    )
    expect(h.prisma.assetVersion.update).toHaveBeenCalledWith({
      where: { id: 'version-1' },
      data: { mime: 'image/webp', sizeBytes: 4n, params: { role: 'thumbnail' } }
    })
    expect(h.prisma.assetVersion.create).not.toHaveBeenCalled()
  })

  it('gives up for good when the asset or its original is gone, and lets storage errors bubble for a retry', async () => {
    const gone = harness()
    gone.state.asset = null
    await expect(gone.handler.run(job, gone.report)).rejects.toBeInstanceOf(PermanentJobError)
    await expect(gone.handler.run({ ...job, assetId: null }, gone.report)).rejects.toBeInstanceOf(PermanentJobError)

    const flaky = harness()
    flaky.storage.sha256.mockRejectedValueOnce(new Error('socket hang up'))
    await expect(flaky.handler.run(job, flaky.report)).rejects.toThrow('socket hang up')
    expect(flaky.prisma.asset.updateMany).not.toHaveBeenCalled()
  })

  it('marks a still-processing asset failed when the job ends in failure', async () => {
    const h = harness()
    await h.handler.failed(job)
    expect(h.prisma.asset.updateMany).toHaveBeenCalledWith({
      where: { id: ASSET, organizationId: ORG, status: 'processing' },
      data: { status: 'failed' }
    })
    await h.handler.failed({ ...job, assetId: null })
    expect(h.prisma.asset.updateMany).toHaveBeenCalledTimes(1)
  })
})

describe('@m1.1 thumbnail arguments', () => {
  it('picks a frame one second in, or a tenth of the way through a short clip', () => {
    expect(thumbnailSeekSeconds(60_000)).toBe(1)
    expect(thumbnailSeekSeconds(4_000)).toBe(0.4)
    expect(thumbnailSeekSeconds(null)).toBe(0)
    expect(thumbnailSeekSeconds(0)).toBe(0)
  })

  it('restricts ffmpeg to plain HTTP(S) media containers and writes one WebP to stdout', () => {
    for (const kind of ['image', 'video', 'audio'] as const) {
      const args = thumbnailArgs('https://storage.test/file', kind, 4_000)
      expect(args.slice(0, 6)).toEqual([
        '-v',
        'error',
        '-protocol_whitelist',
        'http,https,tcp,tls',
        '-format_whitelist',
        expect.not.stringMatching(/hls|dash|concat|svg/)
      ])
      expect(args.slice(-9)).toEqual(['-frames:v', '1', '-c:v', 'libwebp', '-quality', '75', '-f', 'webp', 'pipe:1'])
    }
    const video = thumbnailArgs('u', 'video', 4_000)
    expect(video.slice(video.indexOf('-ss'), video.indexOf('-ss') + 4)).toEqual(['-ss', '0.400', '-i', 'u'])
    expect(thumbnailArgs('u', 'image', null)).not.toContain('-ss')
    expect(thumbnailArgs('u', 'image', null).join(' ')).toContain("scale='min(640,iw)'")
    expect(thumbnailArgs('u', 'audio', 2_000).join(' ')).toContain('showwavespic=s=640x160')
  })
})
