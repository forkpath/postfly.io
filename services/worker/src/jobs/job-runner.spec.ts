import type { JobRow } from './job.store'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { enabledJobQueues, schedulerEnabled } from './job-queues'
import { JobRunner } from './job-runner'
import { JobScheduler } from './job-scheduler'
import { PermanentJobError, TransientJobError } from './job.error'
import { readFfprobeOutput } from './media-probe'

// Decorator metadata keeps the DI tokens; the unit tests pass in-memory collaborators instead.
vi.mock('@libs/pg-dao', () => ({ PrismaService: class {}, Prisma: { DbNull: null } }))
vi.mock('@libs/server-redis', () => ({ RedisService: class {} }))

const base: JobRow = {
  id: '11111111-1111-4111-8111-111111111111',
  organizationId: 'org-1',
  userId: 'user-1',
  type: 'media.extract-metadata',
  status: 'queued',
  progress: 0,
  assetId: '22222222-2222-4222-8222-222222222222',
  error: null,
  attempts: 0,
  updatedAt: new Date('2026-12-15T08:00:00.000Z')
}
const envelope = {
  id: base.id,
  type: 'asset.created',
  version: 1 as const,
  occurredAt: '2026-12-15T08:00:00.000Z',
  correlationId: 'corr-1',
  actor: { userId: 'user-1', organizationId: 'org-1' },
  payload: {}
}

function harness(initial: JobRow | null = base) {
  let job = initial ? { ...initial } : null
  const set = (patch: Partial<JobRow>) => {
    job = job ? { ...job, ...patch } : job
    return job
  }
  const jobs = {
    find: vi.fn(async (organizationId: string) => (job && job.organizationId === organizationId ? job : null)),
    start: vi.fn(async () =>
      job && ['queued', 'running'].includes(job.status) ? set({ status: 'running', attempts: job.attempts + 1 }) : null
    ),
    progress: vi.fn(async (_id: string, progress: number) => set({ progress })),
    succeed: vi.fn(async () => set({ status: 'succeeded', progress: 100 })),
    fail: vi.fn(async (_id: string, error: JobRow['error'], final: boolean) =>
      set({ status: final ? 'failed' : 'queued', error })
    )
  }
  const statuses: string[] = []
  const endings: string[] = []
  const events = { updated: vi.fn(async (row: JobRow) => void statuses.push(`${row.status}:${row.progress}`)) }
  const handler = {
    run: vi.fn(async (_job: JobRow, report: (p: number) => Promise<void>) => report(80)),
    failed: vi.fn()
  }
  const finished = { finished: vi.fn(async (row: JobRow) => void endings.push(row.status)) }
  const runner = new JobRunner(jobs as never, events as never, finished as never)
  runner.register('media.extract-metadata', handler)
  return { runner, jobs, events, handler, finished, statuses, endings, current: () => job }
}

describe('JobRunner', () => {
  let h: ReturnType<typeof harness>
  beforeEach(() => {
    h = harness()
  })

  it('moves a job through running to succeeded and announces every step', async () => {
    await h.runner.run(envelope, { attempt: 1, maxAttempts: 5 }, base.id)
    expect(h.statuses).toEqual(['running:0', 'running:80', 'succeeded:100'])
    expect(h.current()).toMatchObject({ status: 'succeeded', attempts: 1 })
    expect(h.events.updated).toHaveBeenCalledWith(expect.anything(), 'corr-1')
    expect(h.endings).toEqual(['succeeded'])
    expect(h.finished.finished).toHaveBeenCalledWith(expect.objectContaining({ id: base.id }), 'corr-1')
  })

  it("never touches a job outside the envelope's organization", async () => {
    await h.runner.run(
      { ...envelope, actor: { userId: 'user-2', organizationId: 'org-2' } },
      { attempt: 1, maxAttempts: 5 },
      base.id
    )
    expect(h.jobs.start).not.toHaveBeenCalled()
    expect(h.handler.run).not.toHaveBeenCalled()
    await expect(
      h.runner.run({ ...envelope, actor: { userId: 'user-1' } }, { attempt: 1, maxAttempts: 5 }, base.id)
    ).rejects.toBeInstanceOf(PermanentJobError)
  })

  it('ignores deliveries for jobs that are finished or gone', async () => {
    for (const status of ['succeeded', 'failed', 'canceled'] as const) {
      const done = harness({ ...base, status })
      await done.runner.run(envelope, { attempt: 1, maxAttempts: 5 }, base.id)
      expect(done.handler.run).not.toHaveBeenCalled()
      expect(done.events.updated).not.toHaveBeenCalled()
    }
    const gone = harness(null)
    await gone.runner.run(envelope, { attempt: 1, maxAttempts: 5 }, base.id)
    expect(gone.jobs.start).not.toHaveBeenCalled()
  })

  it('returns a failed attempt to the queue and rethrows so the message is retried', async () => {
    h.handler.run.mockRejectedValueOnce(new TransientJobError('ffprobe_failed', 'ffprobe failed'))
    await expect(h.runner.run(envelope, { attempt: 2, maxAttempts: 5 }, base.id)).rejects.toThrow('ffprobe failed')
    expect(h.current()).toMatchObject({
      status: 'queued',
      error: { code: 'ffprobe_failed', message: 'ffprobe failed' }
    })
    expect(h.handler.failed).not.toHaveBeenCalled()
    expect(h.statuses).toEqual(['running:0', 'queued:0'])
    // Another attempt follows, so nothing has ended yet.
    expect(h.endings).toEqual([])
  })

  it('fails the job on the last attempt and lets the handler clean up', async () => {
    h.handler.run.mockRejectedValueOnce(new Error('boom'))
    await expect(h.runner.run(envelope, { attempt: 5, maxAttempts: 5 }, base.id)).rejects.toThrow('boom')
    expect(h.current()).toMatchObject({ status: 'failed', error: { code: 'internal_error', message: 'boom' } })
    expect(h.handler.failed).toHaveBeenCalledTimes(1)
    expect(h.endings).toEqual(['failed'])
  })

  it('finishes a permanent failure at once without asking for a retry', async () => {
    h.handler.run.mockRejectedValueOnce(new PermanentJobError('unreadable_media', 'not media'))
    await h.runner.run(envelope, { attempt: 1, maxAttempts: 5 }, base.id)
    expect(h.current()).toMatchObject({ status: 'failed', error: { code: 'unreadable_media' } })
    expect(h.handler.failed).toHaveBeenCalledTimes(1)
    expect(h.statuses).toEqual(['running:0', 'failed:0'])
    expect(h.endings).toEqual(['failed'])
  })

  it('fails a job whose type has no handler', async () => {
    const unknown = harness({ ...base, type: 'media.unknown' })
    await unknown.runner.run(envelope, { attempt: 1, maxAttempts: 5 }, base.id)
    expect(unknown.current()).toMatchObject({ status: 'failed', error: { code: 'unsupported_job_type' } })
  })
})

describe('JobScheduler', () => {
  it('claims each stale job before re-delivering it to its queue', async () => {
    const stale = [
      base,
      { ...base, id: '33333333-3333-4333-8333-333333333333' },
      { ...base, id: 'x', type: 'legacy.job' }
    ]
    const jobs = {
      stale: vi.fn(async () => stale),
      touch: vi.fn(async (job: JobRow) => job.id === base.id)
    }
    const amqp = { publish: vi.fn(async () => true) }
    const scheduler = new JobScheduler(jobs as never, amqp as never)
    const now = new Date('2026-12-15T09:00:00.000Z')

    expect(await scheduler.sweep(now)).toBe(1)
    expect(jobs.stale).toHaveBeenCalledWith(new Date(now.getTime() - 60_000), 100)
    // The unknown type is skipped before it is claimed; the job another scheduler claimed is not published.
    expect(jobs.touch).toHaveBeenCalledTimes(2)
    expect(amqp.publish).toHaveBeenCalledTimes(1)
    expect(amqp.publish).toHaveBeenCalledWith(
      'platform.events.v1',
      'jobs.media',
      expect.objectContaining({
        id: base.id,
        type: 'job.dispatch',
        actor: { userId: 'user-1', organizationId: 'org-1' },
        payload: { jobId: base.id }
      }),
      expect.objectContaining({ persistent: true, messageId: base.id })
    )
  })
})

describe('worker roles', () => {
  it('selects queue groups from WORKER_QUEUES', () => {
    expect(enabledJobQueues(undefined)).toEqual(['media', 'ai', 'flow', 'ingest', 'publish', 'index', 'notify'])
    expect(enabledJobQueues(' ALL ')).toHaveLength(7)
    expect(enabledJobQueues('none')).toEqual([])
    expect(enabledJobQueues('ai, media')).toEqual(['media', 'ai'])
    expect(() => enabledJobQueues('media,video')).toThrow('unknown queue groups: video')
  })

  it('runs the scheduler unless it is switched off', () => {
    expect(schedulerEnabled(undefined)).toBe(true)
    expect(schedulerEnabled('true')).toBe(true)
    expect(schedulerEnabled(' FALSE ')).toBe(false)
  })
})

describe('readFfprobeOutput', () => {
  const output = (value: unknown) => JSON.stringify(value)

  it('reads dimensions and duration by asset type', () => {
    const video = output({
      streams: [{ codec_type: 'audio' }, { codec_type: 'video', width: 1920, height: 1080 }],
      format: { duration: '12.3456' }
    })
    expect(readFfprobeOutput(video, 'video')).toEqual({ width: 1920, height: 1080, durationMs: 12346 })
    expect(readFfprobeOutput(video, 'image')).toEqual({ width: 1920, height: 1080, durationMs: null })
    expect(readFfprobeOutput(video, 'audio')).toEqual({ width: null, height: null, durationMs: 12346 })
    expect(
      readFfprobeOutput(output({ streams: [{ codec_type: 'video', width: 8, height: 8, duration: '2' }] }), 'video')
    ).toEqual({ width: 8, height: 8, durationMs: 2000 })
    expect(readFfprobeOutput(output({ streams: [{ codec_type: 'audio' }], format: {} }), 'audio').durationMs).toBeNull()
  })

  it('rejects files that are not what their type claims', () => {
    expect(() => readFfprobeOutput(output({ streams: [{ codec_type: 'audio' }] }), 'video')).toThrow(PermanentJobError)
    expect(() =>
      readFfprobeOutput(output({ streams: [{ codec_type: 'video', width: 0, height: 9 }] }), 'image')
    ).toThrow(PermanentJobError)
    expect(() =>
      readFfprobeOutput(output({ streams: [{ codec_type: 'video', width: 9, height: 9 }] }), 'audio')
    ).toThrow(PermanentJobError)
    expect(() => readFfprobeOutput(output({}), 'image')).toThrow(PermanentJobError)
    expect(() => readFfprobeOutput('not json', 'image')).toThrow(TransientJobError)
  })
})
