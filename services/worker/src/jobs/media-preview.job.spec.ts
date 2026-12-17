import type { JobRow } from './job.store'
import type { ObjectStorage } from './object-storage'
import type { PrismaService } from '@libs/pg-dao'

import { describe, expect, it, vi } from 'vitest'

import { PermanentJobError, TransientJobError } from './job.error'
import { needsPreview, previewArgs, previewProgress, previewTimeoutMs } from './media-preview'
import { MediaPreviewJob } from './media-preview.job'

vi.mock('@libs/pg-dao', () => ({ PrismaService: class {} }))

const ORG = 'org-1'
const ASSET = '00000000-0000-4000-8000-000000000001'
const job: JobRow = {
  id: '00000000-0000-4000-8000-0000000000bb',
  organizationId: ORG,
  userId: 'user-1',
  type: 'media.make-preview',
  status: 'running',
  progress: 0,
  assetId: ASSET,
  error: null,
  attempts: 1,
  updatedAt: new Date()
}

function harness(type: 'image' | 'video' | 'audio' | 'doc' = 'video', mime = 'video/quicktime') {
  const state = {
    asset: {
      id: ASSET,
      type,
      mime,
      userId: 'user-1',
      durationMs: 60_000,
      versions: [{ storageKey: `org/${ORG}/asset/${ASSET}/v1/file` }]
    } as object | null,
    version: null as { id: string; storageKey: string } | null,
    progress: [0, 3, 12, 12, 50, 49, 100]
  }
  const prisma = {
    asset: { findFirst: vi.fn(async () => state.asset), updateMany: vi.fn(async () => ({ count: 1 })) },
    assetVersion: {
      findFirst: vi.fn(async () => state.version),
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({}))
    }
  }
  const storage = {
    signedReadUrl: vi.fn(async (key: string) => `https://storage.test/${key}?X-Amz-Signature=secret`),
    putFile: vi.fn(async () => undefined)
  }
  const dispose = vi.fn(async () => undefined)
  const previewer = {
    preview: vi.fn(
      async (
        _url: string,
        kind: 'video' | 'audio',
        _duration: number | null,
        onProgress: (percent: number) => void
      ) => {
        for (const percent of state.progress) onProgress(percent)
        return {
          path: '/tmp/postfly-preview-x/preview',
          sizeBytes: 1234,
          mime: kind === 'video' ? 'video/mp4' : 'audio/mp4',
          filename: kind === 'video' ? 'preview.mp4' : 'preview.m4a',
          dispose
        }
      }
    )
  }
  const handler = new MediaPreviewJob(
    prisma as unknown as PrismaService,
    storage as unknown as ObjectStorage,
    previewer
  )
  const report = vi.fn<(progress: number) => Promise<void>>(async () => undefined)
  return { handler, state, prisma, storage, previewer, dispose, report }
}

describe('@m1.1 P-3.2 MediaPreviewJob', () => {
  it('transcodes a preview, stores it as the preview rendition and removes the temporary file', async () => {
    const h = harness()
    await h.handler.run(job, h.report)

    // The URL outlives the longest the transcode may run: ten minutes plus a margin for a one-minute clip.
    expect(h.storage.signedReadUrl).toHaveBeenCalledWith(`org/${ORG}/asset/${ASSET}/v1/file`, 900)
    expect(h.previewer.preview).toHaveBeenCalledWith(
      expect.stringContaining('/v1/file'),
      'video',
      60_000,
      expect.any(Function)
    )
    const [key, path, mime] = h.storage.putFile.mock.calls[0] as unknown as [string, string, string]
    expect(key).toMatch(new RegExp(`^org/${ORG}/asset/${ASSET}/[0-9a-f-]{36}/preview\\.mp4$`))
    expect([path, mime]).toEqual(['/tmp/postfly-preview-x/preview', 'video/mp4'])
    expect(h.prisma.assetVersion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        assetId: ASSET,
        organizationId: ORG,
        userId: 'user-1',
        kind: 'rendition',
        storageKey: key,
        mime: 'video/mp4',
        sizeBytes: 1234n,
        params: { role: 'preview' },
        createdByJobId: job.id
      })
    })
    expect(h.prisma.asset.updateMany).toHaveBeenCalledWith({
      where: { id: ASSET, organizationId: ORG },
      data: { updatedAt: expect.any(Date) }
    })
    expect(h.dispose).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(h.prisma.asset.updateMany.mock.calls)).not.toContain('X-Amz')
  })

  it('reports progress in steps of five, forwards only, leaving room for the upload', async () => {
    const h = harness()
    await h.handler.run(job, h.report)
    expect(h.report.mock.calls.map(call => call[0])).toEqual([10, 45, 90])
  })

  it('makes an AAC preview for audio browsers cannot play, and nothing for what needs none', async () => {
    const aiff = harness('audio', 'audio/aiff')
    await aiff.handler.run(job, aiff.report)
    expect(aiff.storage.putFile.mock.calls[0]?.[0 as never]).toMatch(/\/preview\.m4a$/)
    expect(aiff.prisma.assetVersion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ mime: 'audio/mp4', params: { role: 'preview' } })
    })

    for (const [type, mime] of [
      ['audio', 'audio/mpeg'],
      ['image', 'image/png'],
      ['doc', 'text/plain']
    ] as const) {
      const h = harness(type, mime)
      await h.handler.run(job, h.report)
      expect(h.previewer.preview).not.toHaveBeenCalled()
      expect(h.prisma.assetVersion.create).not.toHaveBeenCalled()
    }
  })

  it('overwrites the preview of an earlier attempt instead of adding a second one', async () => {
    const h = harness()
    h.state.version = { id: 'version-1', storageKey: 'org/org-1/asset/a/version-1/preview.mp4' }
    await h.handler.run(job, h.report)
    expect(h.storage.putFile).toHaveBeenCalledWith(
      'org/org-1/asset/a/version-1/preview.mp4',
      '/tmp/postfly-preview-x/preview',
      'video/mp4'
    )
    expect(h.prisma.assetVersion.update).toHaveBeenCalledWith({
      where: { id: 'version-1' },
      data: { mime: 'video/mp4', sizeBytes: 1234n, params: { role: 'preview' } }
    })
    expect(h.prisma.assetVersion.create).not.toHaveBeenCalled()
  })

  it('gives up for good when the asset is gone, and cleans up before a storage error is retried', async () => {
    const gone = harness()
    gone.state.asset = null
    await expect(gone.handler.run(job, gone.report)).rejects.toBeInstanceOf(PermanentJobError)
    await expect(gone.handler.run({ ...job, assetId: null }, gone.report)).rejects.toBeInstanceOf(PermanentJobError)

    const flaky = harness()
    flaky.storage.putFile.mockRejectedValueOnce(new Error('socket hang up'))
    await expect(flaky.handler.run(job, flaky.report)).rejects.toThrow('socket hang up')
    expect(flaky.prisma.assetVersion.create).not.toHaveBeenCalled()
    expect(flaky.dispose).toHaveBeenCalledTimes(1)

    const broken = harness()
    broken.previewer.preview.mockRejectedValueOnce(new TransientJobError('ffmpeg_failed', 'ffmpeg failed'))
    await expect(broken.handler.run(job, broken.report)).rejects.toBeInstanceOf(TransientJobError)
    expect(broken.storage.putFile).not.toHaveBeenCalled()
  })
})

describe('@m1.1 P-3.2 preview rules', () => {
  it('previews every video, and only the audio formats browsers do not play', () => {
    expect(needsPreview('video', 'video/mp4')).toBe(true)
    expect(needsPreview('audio', 'audio/aiff')).toBe(true)
    expect(needsPreview('audio', 'audio/ogg')).toBe(true)
    expect(needsPreview('audio', 'Audio/MPEG; charset=binary')).toBe(false)
    expect(needsPreview('audio', 'audio/x-wav')).toBe(false)
    expect(needsPreview('image', 'image/png')).toBe(false)
    expect(needsPreview('doc', 'text/markdown')).toBe(false)
  })

  it('restricts ffmpeg to plain HTTP(S) media containers and writes a fast-start MP4 that fits 720p', () => {
    const args = previewArgs('https://storage.test/file', 'video', '/tmp/out/preview.mp4')
    expect(args.slice(0, 9)).toEqual([
      '-v',
      'error',
      '-nostdin',
      '-protocol_whitelist',
      'http,https,tcp,tls',
      '-format_whitelist',
      expect.stringContaining('mov,mp4'),
      '-i',
      'https://storage.test/file'
    ])
    expect(args[6]).not.toMatch(/hls|dash|concat|svg/)
    const text = args.join(' ')
    expect(text).toContain('-map 0:v:0 -map 0:a:0?')
    expect(text).toContain(
      "scale=w='if(gte(iw,ih),min(1280,iw),min(720,iw))':h='if(gte(iw,ih),min(720,ih),min(1280,ih))'"
    )
    expect(text).toContain('force_original_aspect_ratio=decrease:force_divisible_by=2')
    expect(text).toContain('-fpsmax 30 -c:v libx264 -preset veryfast -crf 28 -pix_fmt yuv420p -c:a aac -b:a 128k -ac 2')
    expect(text).toMatch(/-map_metadata -1 -movflags \+faststart -f mp4 -progress pipe:1 -y \/tmp\/out\/preview\.mp4$/)
  })

  it('keeps only the first audio stream for an audio preview', () => {
    const text = previewArgs('https://storage.test/file', 'audio', '/tmp/out/preview.m4a').join(' ')
    expect(text).toContain('-map 0:a:0 -vn -sn -dn -c:a aac -b:a 128k -ac 2')
    expect(text).not.toContain('libx264')
  })

  it('allows four times the running time, between ten minutes and three hours', () => {
    expect(previewTimeoutMs(null)).toBe(600_000)
    expect(previewTimeoutMs(60_000)).toBe(600_000)
    expect(previewTimeoutMs(600_000)).toBe(2_400_000)
    expect(previewTimeoutMs(10 * 3_600_000)).toBe(3 * 3_600_000)
  })

  it('reads how far ffmpeg is from its progress output', () => {
    const chunk = 'frame=10\nout_time_us=1500000\nout_time_ms=1500000\nprogress=continue\nout_time_us=3000000\n'
    expect(previewProgress(chunk, 6000)).toBe(50)
    expect(previewProgress('out_time_ms=12000000\n', 6000)).toBe(100)
    expect(previewProgress('frame=1\nprogress=continue\n', 6000)).toBeNull()
    expect(previewProgress('out_time_us=1\n', null)).toBeNull()
  })
})
