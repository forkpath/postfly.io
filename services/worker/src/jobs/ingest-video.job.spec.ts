import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { JobDispatcher } from './job-dispatch'
import type { JobRow } from './job.store'
import type { ObjectStorage } from './object-storage'
import type { VideoFetch } from './video-fetch'
import type { PrismaService } from '@libs/pg-dao'

import { describe, expect, it, vi } from 'vitest'

import { INGEST_VIDEO_MAX_BYTES } from '@libs/asset-contract'

import { ingestedIds } from './ingest-image.job'
import { IngestVideoJob } from './ingest-video.job'
import { PermanentJobError, TransientJobError } from './job.error'
import { VideoFetchError } from './video-fetch'

vi.mock('@libs/pg-dao', () => ({ PrismaService: class {} }))

const ORG = 'org-1'
const JOB = '00000000-0000-4000-8000-0000000000aa'
const PAGE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
const ALL = 'extension.video-capture'
const P1 = '00000000-0000-4000-8000-0000000000a1'
const P_GONE = '00000000-0000-4000-8000-0000000000a2'
const T1 = '00000000-0000-4000-8000-0000000000b1'
const T_GONE = '00000000-0000-4000-8000-0000000000b2'
const job: JobRow = {
  id: JOB,
  organizationId: ORG,
  userId: 'user-1',
  type: 'ingest.video',
  status: 'running',
  progress: 0,
  assetId: null,
  error: null,
  attempts: 1,
  updatedAt: new Date()
}

function harness() {
  const state = {
    input: { url: PAGE, site: 'youtube', sourceTitle: 'A talk - YouTube', projectId: null, tagIds: [] } as unknown,
    flags: [
      { key: ALL, enabled: true },
      { key: `${ALL}.youtube`, enabled: true }
    ],
    rules: [] as unknown[],
    projects: [] as string[],
    tags: [] as string[],
    directory: ''
  }
  const prisma = {
    job: {
      findFirst: vi.fn(async () => ({ input: state.input })),
      updateMany: vi.fn((args: unknown) => ({ op: 'job.updateMany', args }))
    },
    featureFlag: { findMany: vi.fn(async () => state.flags) },
    videoSiteRule: { findMany: vi.fn(async () => state.rules) },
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
  const storage = { putFile: vi.fn(async () => undefined) }
  const dispatcher = { followUp: vi.fn(async () => 'job-2') }
  const fetchVideo = vi.fn<VideoFetch>(async (_address, options) => {
    state.directory = options.directory
    const path = join(options.directory, 'video.mp4')
    await writeFile(path, 'movie')
    return { path, contentType: 'video/mp4', sizeBytes: 5, title: 'A talk about harbors' }
  })
  const handler = new IngestVideoJob(
    prisma as unknown as PrismaService,
    storage as unknown as ObjectStorage,
    dispatcher as unknown as JobDispatcher,
    fetchVideo
  )
  const report = vi.fn<(progress: number) => Promise<void>>(async () => undefined)
  return { handler, state, prisma, storage, dispatcher, fetchVideo, report }
}

describe('@m1.3 C-1.4 IngestVideoJob', () => {
  it('downloads the video, stores it and adds it to the library like an upload', async () => {
    const h = harness()
    const { assetId, versionId } = ingestedIds(JOB)
    await h.handler.run(job, h.report)

    const [address, options] = h.fetchVideo.mock.calls[0] ?? []
    expect(address).toBe(PAGE)
    expect(options).toMatchObject({ maxBytes: INGEST_VIDEO_MAX_BYTES, timeoutMs: 30 * 60 * 1000 })

    const storageKey = `org/${ORG}/asset/${assetId}/${versionId}/video.mp4`
    expect(h.storage.putFile).toHaveBeenCalledWith(storageKey, join(h.state.directory, 'video.mp4'), 'video/mp4')
    expect(h.prisma.asset.create).toHaveBeenCalledWith({
      data: {
        id: assetId,
        organizationId: ORG,
        userId: 'user-1',
        type: 'video',
        title: 'A talk about harbors',
        source: 'extension',
        sourceUrl: PAGE,
        sourceTitle: 'A talk - YouTube',
        projectId: null,
        status: 'processing',
        mime: 'video/mp4',
        sizeBytes: 5n
      }
    })
    expect(h.prisma.assetVersion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ id: versionId, assetId, kind: 'original', storageKey, sizeBytes: 5n })
    })
    expect(h.prisma.job.updateMany).toHaveBeenCalledWith({
      where: { id: JOB, organizationId: ORG },
      data: { assetId }
    })
    expect(h.prisma.$transaction).toHaveBeenCalledTimes(1)
    expect(h.dispatcher.followUp).toHaveBeenCalledWith(job, assetId, 'media.extract-metadata')
    expect(h.report.mock.calls.map(([progress]) => progress)).toEqual([60, 90])
    // The working directory does not outlive the job.
    expect(existsSync(h.state.directory)).toBe(false)
  })

  it('names the asset after the page when the site gives no title', async () => {
    const h = harness()
    h.fetchVideo.mockImplementationOnce(async (_address, options) => {
      const path = join(options.directory, 'video.mp4')
      await writeFile(path, 'movie')
      return { path, contentType: 'video/mp4', sizeBytes: 5, title: null }
    })
    await h.handler.run(job, h.report)
    expect(h.prisma.asset.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ title: 'A talk - YouTube' })
    })
  })

  it('files it in the project and tags that still exist in this workspace', async () => {
    const h = harness()
    h.state.input = { url: PAGE, site: 'youtube', sourceTitle: null, projectId: P1, tagIds: [T1, T_GONE] }
    h.state.projects = [P1]
    h.state.tags = [T1]
    await h.handler.run(job, h.report)
    expect(h.prisma.project.findFirst).toHaveBeenCalledWith({
      where: { id: P1, organizationId: ORG },
      select: { id: true }
    })
    expect(h.prisma.asset.create).toHaveBeenCalledWith({ data: expect.objectContaining({ projectId: P1 }) })
    expect(h.prisma.assetTag.createMany).toHaveBeenCalledWith({
      data: [{ assetId: ingestedIds(JOB).assetId, tagId: T1, organizationId: ORG, userId: 'user-1' }]
    })

    const gone = harness()
    gone.state.input = { url: PAGE, site: 'youtube', sourceTitle: null, projectId: P_GONE, tagIds: [] }
    await gone.handler.run(job, gone.report)
    expect(gone.prisma.asset.create).toHaveBeenCalledWith({ data: expect.objectContaining({ projectId: null }) })
  })

  it('@m1.3 A7 downloads nothing once the site, or video saving as a whole, is switched off', async () => {
    for (const flags of [[], [{ key: ALL, enabled: true }], [{ key: `${ALL}.youtube`, enabled: true }]]) {
      const h = harness()
      h.state.flags = flags
      const failure = await h.handler.run(job, h.report).catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(PermanentJobError)
      expect(failure).toMatchObject({ code: 'site_not_enabled' })
      expect(h.fetchVideo).not.toHaveBeenCalled()
      expect(h.prisma.asset.create).not.toHaveBeenCalled()
    }
  })

  it('@m1.3 A8 goes by the rules as they are when it runs; a stored row that is not a rule is ignored', async () => {
    const moved = harness()
    moved.state.rules = [{ site: 'youtube', hosts: ['www.youtube.com'], pages: ['^/clip/'], player: null }]
    await expect(moved.handler.run(job, moved.report)).rejects.toMatchObject({ code: 'site_not_enabled' })

    const broken = harness()
    broken.state.rules = [{ site: 'youtube', hosts: [], pages: ['('], player: null }]
    await broken.handler.run(job, broken.report)
    expect(broken.fetchVideo).toHaveBeenCalledTimes(1)
  })

  it('@m1.3 A11 does not download again when an earlier attempt already made the asset', async () => {
    const h = harness()
    const assetId = ingestedIds(JOB).assetId
    await h.handler.run({ ...job, assetId }, h.report)
    expect(h.fetchVideo).not.toHaveBeenCalled()
    expect(h.storage.putFile).not.toHaveBeenCalled()
    expect(h.prisma.asset.create).not.toHaveBeenCalled()
    expect(h.dispatcher.followUp).toHaveBeenCalledWith({ ...job, assetId }, assetId, 'media.extract-metadata')
  })

  it('fails for good on a job without usable input or a video that cannot be had, and retries the rest', async () => {
    const empty = harness()
    empty.state.input = { url: 'file:///etc/passwd', site: 'youtube' }
    await expect(empty.handler.run(job, empty.report)).rejects.toMatchObject({ code: 'invalid_input' })
    expect(empty.fetchVideo).not.toHaveBeenCalled()

    const gone = harness()
    gone.fetchVideo.mockRejectedValueOnce(new VideoFetchError('video_unavailable', 'Private video', false))
    const permanent = await gone.handler.run(job, gone.report).catch((error: unknown) => error)
    expect(permanent).toBeInstanceOf(PermanentJobError)
    expect(permanent).toMatchObject({ code: 'video_unavailable' })

    const busy = harness()
    busy.fetchVideo.mockImplementationOnce(async (_address, options) => {
      busy.state.directory = options.directory
      throw new VideoFetchError('download_failed', 'HTTP Error 503', true)
    })
    const transient = await busy.handler.run(job, busy.report).catch((error: unknown) => error)
    expect(transient).toBeInstanceOf(TransientJobError)
    expect(busy.prisma.asset.create).not.toHaveBeenCalled()
    expect(existsSync(busy.state.directory)).toBe(false)

    const crash = harness()
    crash.fetchVideo.mockRejectedValueOnce(new Error('boom'))
    await expect(crash.handler.run(job, crash.report)).rejects.toThrow('boom')
  })
})
