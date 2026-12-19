import type { JobView } from '~/domain/content/content.ports'

import { describe, expect, it, vi } from 'vitest'

import { ContentError } from '~/domain/content/content.error'

import { JobUseCases } from './asset.use-cases'

const now = new Date('2026-12-18T02:00:00.000Z')
const earlier = new Date('2026-12-18T01:00:00.000Z')
const scope = { userId: 'user-2', organizationId: 'org-1' }
const JOB = '00000000-0000-4000-8000-0000000000aa'

function harness(status: JobView['status'] = 'failed') {
  const state = {
    member: true,
    job: {
      id: JOB,
      organizationId: 'org-1',
      userId: 'user-1',
      type: 'media.extract-metadata',
      status,
      progress: 40,
      assetId: '00000000-0000-4000-8000-000000000001',
      assetTitle: 'Harbor',
      parentRunId: null,
      attempts: 5,
      error: status === 'failed' ? { code: 'ffprobe_failed', message: 'ffprobe failed' } : null,
      createdAt: earlier,
      updatedAt: earlier,
      startedAt: earlier,
      finishedAt: status === 'failed' ? earlier : null
    } as JobView | null,
    requeued: true,
    created: 'created' as 'created' | 'exists' | 'taken',
    ownsReferences: true
  }
  const jobs = {
    find: vi.fn(async () => state.job),
    list: vi.fn(async () => ({ items: [], nextCursor: null })),
    requeue: vi.fn(async () => state.requeued),
    createQueued: vi.fn(async () => state.created)
  }
  const access = {
    authorize: vi.fn(async () => {
      if (!state.member) throw new ContentError('forbidden')
    })
  }
  const events = { assetCreated: vi.fn(async () => undefined), jobQueued: vi.fn(async () => undefined) }
  const logger = { warn: vi.fn() }
  const references = { ownsReferences: vi.fn(async () => state.ownsReferences) }
  const useCases = new JobUseCases(jobs, access, events, () => now, logger, references)
  return { state, jobs, access, events, logger, references, useCases }
}

describe('@m1.1 P-7.2 retrying a job', () => {
  it('puts a failed job back in the queue under the same id and tells its queue group', async () => {
    const h = harness()
    const job = await h.useCases.retry(scope, JOB)

    expect(h.access.authorize).toHaveBeenCalledWith(scope, 'write')
    expect(job).toMatchObject({
      id: JOB,
      status: 'queued',
      progress: 0,
      error: null,
      finishedAt: null,
      attempts: 5,
      updatedAt: now,
      assetTitle: 'Harbor'
    })
    expect(h.jobs.requeue).toHaveBeenCalledWith(expect.objectContaining({ id: JOB, status: 'queued', updatedAt: now }))
    // The person who asked for the retry is the actor; the job keeps its owner.
    expect(h.events.jobQueued).toHaveBeenCalledWith(
      { userId: 'user-2', organizationId: 'org-1', correlationId: '' },
      { id: JOB, type: 'media.extract-metadata' }
    )
    expect(h.jobs.requeue.mock.invocationCallOrder[0]).toBeLessThan(h.events.jobQueued.mock.invocationCallOrder[0] ?? 0)
  })

  it.each(['queued', 'running', 'succeeded', 'canceled'] as const)('refuses a job that is %s', async status => {
    const h = harness(status)
    await expect(h.useCases.retry(scope, JOB)).rejects.toMatchObject({ code: 'conflict' })
    expect(h.jobs.requeue).not.toHaveBeenCalled()
    expect(h.events.jobQueued).not.toHaveBeenCalled()
  })

  it('refuses when someone else retried it first, a job of another organization, and a non-member', async () => {
    const raced = harness()
    raced.state.requeued = false
    await expect(raced.useCases.retry(scope, JOB)).rejects.toMatchObject({ code: 'conflict' })
    expect(raced.events.jobQueued).not.toHaveBeenCalled()

    const missing = harness()
    missing.state.job = null
    await expect(missing.useCases.retry(scope, JOB)).rejects.toMatchObject({ code: 'not_found' })
    expect(missing.jobs.find).toHaveBeenCalledWith('org-1', JOB)

    const stranger = harness()
    stranger.state.member = false
    await expect(stranger.useCases.retry(scope, JOB)).rejects.toMatchObject({ code: 'forbidden' })
    expect(stranger.jobs.find).not.toHaveBeenCalled()
  })

  it('keeps the job queued when the broker cannot be reached; the sweep delivers it later', async () => {
    const h = harness()
    h.events.jobQueued.mockRejectedValueOnce(new Error('broker closed'))
    await expect(h.useCases.retry(scope, JOB)).resolves.toMatchObject({ status: 'queued' })
    expect(h.logger.warn).toHaveBeenCalledWith(expect.stringContaining(JOB))
  })
})

describe('@m1.3 C-1.1 asking the server to fetch an image', () => {
  const request = {
    id: JOB,
    url: 'https://images.example.com/harbor.jpg',
    sourceUrl: 'https://example.com/gallery',
    sourceTitle: 'Gallery',
    correlationId: 'corr-1'
  }

  it('queues one download job under the id the client chose and tells the ingest queue', async () => {
    const h = harness()
    await expect(h.useCases.ingestImage(scope, request)).resolves.toEqual({ jobId: JOB })

    expect(h.access.authorize).toHaveBeenCalledWith(scope, 'write')
    expect(h.jobs.createQueued).toHaveBeenCalledWith(
      expect.objectContaining({
        id: JOB,
        organizationId: 'org-1',
        userId: 'user-2',
        type: 'ingest.image',
        status: 'queued',
        assetId: null
      }),
      { url: request.url, sourceUrl: request.sourceUrl, sourceTitle: request.sourceTitle, projectId: null, tagIds: [] }
    )
    expect(h.events.jobQueued).toHaveBeenCalledWith(
      { userId: 'user-2', organizationId: 'org-1', correlationId: 'corr-1' },
      { id: JOB, type: 'ingest.image' }
    )
  })

  it('stores missing page details as null', async () => {
    const h = harness()
    await h.useCases.ingestImage(scope, { id: JOB, url: request.url })
    expect(h.jobs.createQueued).toHaveBeenCalledWith(expect.anything(), {
      url: request.url,
      sourceUrl: null,
      sourceTitle: null,
      projectId: null,
      tagIds: []
    })
  })

  it('@m1.3 C-1.5 files the image in the chosen project and tags, and refuses ones the workspace does not have', async () => {
    const PROJECT = '00000000-0000-4000-8000-0000000000a1'
    const TAG = '00000000-0000-4000-8000-0000000000b1'
    const h = harness()
    await h.useCases.ingestImage(scope, { ...request, projectId: PROJECT, tagIds: [TAG, TAG] })
    expect(h.references.ownsReferences).toHaveBeenCalledWith('org-1', PROJECT, [TAG])
    expect(h.jobs.createQueued).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ projectId: PROJECT, tagIds: [TAG] })
    )

    const foreign = harness()
    foreign.state.ownsReferences = false
    await expect(foreign.useCases.ingestImage(scope, { ...request, projectId: PROJECT })).rejects.toMatchObject({
      code: 'invalid',
      reason: 'unknown_project_or_tag'
    })
    expect(foreign.jobs.createQueued).not.toHaveBeenCalled()
  })

  it('@m1.3 A11 answers a repeated request with the same job and does not queue it again', async () => {
    const h = harness()
    h.state.created = 'exists'
    await expect(h.useCases.ingestImage(scope, request)).resolves.toEqual({ jobId: JOB })
    expect(h.events.jobQueued).not.toHaveBeenCalled()
  })

  it('@m1.3 A10 refuses an id that belongs to someone else, and a non-member', async () => {
    const taken = harness()
    taken.state.created = 'taken'
    await expect(taken.useCases.ingestImage(scope, request)).rejects.toMatchObject({
      code: 'conflict',
      reason: 'id_in_use'
    })
    expect(taken.events.jobQueued).not.toHaveBeenCalled()

    const stranger = harness()
    stranger.state.member = false
    await expect(stranger.useCases.ingestImage(scope, request)).rejects.toMatchObject({ code: 'forbidden' })
    expect(stranger.jobs.createQueued).not.toHaveBeenCalled()
  })

  it('keeps the job when the broker cannot be reached; the sweep delivers it later', async () => {
    const h = harness()
    h.events.jobQueued.mockRejectedValueOnce(new Error('broker closed'))
    await expect(h.useCases.ingestImage(scope, request)).resolves.toEqual({ jobId: JOB })
    expect(h.logger.warn).toHaveBeenCalledWith(expect.stringContaining(JOB))
  })
})
