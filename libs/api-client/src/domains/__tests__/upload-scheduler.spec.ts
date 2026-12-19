import type { UploadCandidate, UploadJob } from '../upload-scheduler'

import { describe, expect, it, vi } from 'vitest'

import { ApiError, ApiNetworkError } from '@libs/api-core'

import { UploadPartError } from '../content'
import { classifyUploadFailure, UploadScheduler } from '../upload-scheduler'

const file = (name: string, mime = 'image/png', size = 100): UploadCandidate => ({
  name,
  mime,
  size,
  open: () => new Blob(['x'])
})

/** Uploads that finish or fail when the test says so, a clock the test advances, a network it switches. */
function harness(options: { concurrency?: number; retryDelaysMs?: number[] } = {}) {
  const jobs: Array<UploadJob & { resolve(): void; reject(error: unknown): void }> = []
  const timers: Array<{ at: number; callback: () => void; cancelled: boolean }> = []
  let clock = 0
  let online = true
  const onlineListeners = new Set<() => void>()
  const onDone = vi.fn()
  const onSessionStart = vi.fn()
  const onSessionEnd = vi.fn()
  const scheduler = new UploadScheduler({
    concurrency: options.concurrency ?? 2,
    retryDelaysMs: options.retryDelaysMs ?? [1000, 5000],
    onDone,
    onSessionStart,
    onSessionEnd,
    upload: job =>
      new Promise<void>((resolve, reject) => {
        jobs.push({ ...job, resolve, reject })
      }),
    network: {
      isOnline: () => online,
      subscribe: listener => {
        onlineListeners.add(listener)
        return () => onlineListeners.delete(listener)
      }
    },
    schedule: (callback, delayMs) => {
      const timer = { at: clock + delayMs, callback, cancelled: false }
      timers.push(timer)
      return () => {
        timer.cancelled = true
      }
    }
  })
  const settle = () => new Promise(resolve => setTimeout(resolve, 0))
  return {
    scheduler,
    jobs,
    onDone,
    onSessionStart,
    onSessionEnd,
    onlineListeners,
    settle,
    states: () => Object.fromEntries(scheduler.getSnapshot().map(item => [item.name, item.state])),
    item: (name: string) => scheduler.getSnapshot().find(entry => entry.name === name),
    job: (name: string) => {
      const found = [...jobs].reverse().find(entry => entry.candidate.name === name)
      if (!found) throw new Error(`No upload was started for ${name}`)
      return found
    },
    started: (name: string) => jobs.filter(entry => entry.candidate.name === name).length,
    advance: (ms: number) => {
      clock += ms
      for (const timer of timers.filter(entry => !entry.cancelled && entry.at <= clock)) {
        timer.cancelled = true
        timer.callback()
      }
    },
    setOnline: (value: boolean) => {
      online = value
      if (value) for (const listener of onlineListeners) listener()
    }
  }
}

describe('@m1.1 C-1.1 UploadScheduler', () => {
  it('uploads a few files at a time, in the order they were added, and passes the destination along', async () => {
    const h = harness()
    const destination = { projectId: 'project-1', tagIds: ['tag-1'] }
    expect(h.scheduler.start([file('a'), file('b'), file('c'), file('d')], destination)).toBe(0)
    expect(h.states()).toEqual({ a: 'uploading', b: 'uploading', c: 'queued', d: 'queued' })
    expect(h.job('a').destination).toBe(destination)

    h.job('a').onProgress({ uploadId: 'up-a', uploadedBytes: 40, totalBytes: 100 })
    expect(h.item('a')).toMatchObject({ percent: 40, resumeUploadId: 'up-a' })
    h.job('a').resolve()
    await h.settle()
    expect(h.states()).toEqual({ a: 'done', b: 'uploading', c: 'uploading', d: 'queued' })
    expect(h.item('a')?.percent).toBe(100)
    expect(h.onDone).toHaveBeenCalledTimes(1)
  })

  it('rejects unsupported and oversized files without uploading them, and reports how many', () => {
    const h = harness()
    const rejected = h.scheduler.start([
      file('setup.exe', 'application/x-msdownload'),
      file('empty.png', 'image/png', 0),
      file('ok.png')
    ])
    expect(rejected).toBe(2)
    expect(h.item('setup.exe')).toMatchObject({ state: 'rejected', rejection: 'unsupported' })
    expect(h.item('empty.png')).toMatchObject({ state: 'rejected', rejection: 'tooLarge' })
    expect(h.jobs.map(job => job.candidate.name)).toEqual(['ok.png'])
  })

  it('C-1.2 resumes by itself after a failed part, from the same upload, after the retry delay', async () => {
    const h = harness()
    h.scheduler.start([file('big')])
    h.job('big').onProgress({ uploadId: 'up-1', uploadedBytes: 60, totalBytes: 100 })
    h.job('big').reject(new UploadPartError(7, null, 'up-1'))
    await h.settle()
    expect(h.item('big')).toMatchObject({ state: 'waiting', percent: 60, resumeUploadId: 'up-1' })

    h.advance(999)
    expect(h.started('big')).toBe(1)
    h.advance(1)
    expect(h.item('big')?.state).toBe('uploading')
    expect(h.job('big').resumeUploadId).toBe('up-1')
    h.job('big').resolve()
    await h.settle()
    expect(h.item('big')?.state).toBe('done')
  })

  it('C-1.2 stops retrying after the last delay and lets the user retry by hand, still resuming', async () => {
    const h = harness({ retryDelaysMs: [1000] })
    h.scheduler.start([file('big')])
    h.job('big').reject(new UploadPartError(1, 503, 'up-1'))
    await h.settle()
    h.advance(1000)
    h.job('big').reject(new UploadPartError(1, 503, 'up-1'))
    await h.settle()
    expect(h.item('big')).toMatchObject({ state: 'failed', resumeUploadId: 'up-1' })

    h.scheduler.retry('unknown')
    h.scheduler.retry(h.item('big')?.key ?? '')
    expect(h.item('big')?.state).toBe('uploading')
    expect(h.job('big').resumeUploadId).toBe('up-1')
    // The count starts over: one more automatic retry is available.
    h.job('big').reject(new ApiNetworkError('offline'))
    await h.settle()
    expect(h.item('big')?.state).toBe('waiting')
  })

  it('C-1.2 waits while offline without using up retries, and continues the moment the network is back', async () => {
    const h = harness({ retryDelaysMs: [] })
    h.scheduler.start([file('a'), file('b'), file('c')])
    h.job('a').onProgress({ uploadId: 'up-a', uploadedBytes: 50, totalBytes: 100 })
    h.setOnline(false)
    h.job('a').reject(new UploadPartError(3, null, 'up-a'))
    h.job('b').reject(new ApiNetworkError('offline'))
    await h.settle()
    // Nothing new starts while offline: the third file stays queued.
    expect(h.states()).toEqual({ a: 'waiting', b: 'waiting', c: 'queued' })
    expect(h.started('c')).toBe(0)

    h.setOnline(true)
    expect(h.states()).toEqual({ a: 'uploading', b: 'uploading', c: 'queued' })
    expect(h.job('a').resumeUploadId).toBe('up-a')
    expect(h.item('a')?.percent).toBe(50)
  })

  it('a retry that is already waiting on its delay also restarts when the network comes back', async () => {
    const h = harness()
    h.scheduler.start([file('a')])
    h.job('a').reject(new UploadPartError(1, null, 'up-a'))
    await h.settle()
    expect(h.item('a')?.state).toBe('waiting')
    h.setOnline(true)
    expect(h.started('a')).toBe(2)
    // The cancelled timer does not start it a third time.
    h.advance(10_000)
    expect(h.started('a')).toBe(2)
  })

  it('gives up at once when the server refuses the upload, and starts over when the session is gone', async () => {
    const h = harness()
    h.scheduler.start([file('refused'), file('expired')])
    h.job('refused').reject(new ApiError('quota', { status: 403 }))
    h.job('expired').onProgress({ uploadId: 'up-old', uploadedBytes: 80, totalBytes: 100 })
    h.job('expired').reject(new ApiError('gone', { status: 404 }))
    await h.settle()
    expect(h.item('refused')?.state).toBe('failed')
    expect(h.item('expired')).toMatchObject({ state: 'waiting', percent: 0 })
    expect(h.item('expired')?.resumeUploadId).toBeUndefined()
    h.advance(1000)
    expect(h.job('expired').resumeUploadId).toBeUndefined()
  })

  it('classifies failures: parts and network retry, refusals do not, a lost session restarts', () => {
    expect(classifyUploadFailure(new UploadPartError(1, 403, 'up'), true)).toBe('retry')
    expect(classifyUploadFailure(new ApiNetworkError('x'), false)).toBe('retry')
    expect(classifyUploadFailure(new ApiError('x', { status: 500 }), false)).toBe('retry')
    expect(classifyUploadFailure(new ApiError('x', { status: 429 }), false)).toBe('retry')
    expect(classifyUploadFailure(new ApiError('x', { status: 408 }), false)).toBe('retry')
    expect(classifyUploadFailure(new ApiError('x'), false)).toBe('retry')
    expect(classifyUploadFailure(new ApiError('x', { status: 422 }), false)).toBe('give-up')
    expect(classifyUploadFailure(new ApiError('x', { status: 404 }), false)).toBe('give-up')
    expect(classifyUploadFailure(new ApiError('x', { status: 410 }), true)).toBe('restart')
    expect(classifyUploadFailure(Object.assign(new Error('bad shape'), { name: 'ZodError' }), false)).toBe('give-up')
    expect(classifyUploadFailure('boom', false)).toBe('retry')
  })

  it('dismissing cancels an upload in flight, frees its slot and forgets a pending retry', async () => {
    const h = harness({ concurrency: 1 })
    h.scheduler.start([file('a'), file('b')])
    const signal = h.job('a').signal
    h.scheduler.dismiss(h.item('a')?.key ?? '')
    expect(signal.aborted).toBe(true)
    h.job('a').reject(new Error('aborted'))
    await h.settle()
    expect(h.states()).toEqual({ b: 'uploading' })

    h.job('b').reject(new UploadPartError(1, null, 'up-b'))
    await h.settle()
    h.scheduler.dismiss(h.item('b')?.key ?? '')
    h.scheduler.dismiss('unknown')
    h.advance(10_000)
    expect(h.scheduler.getSnapshot()).toEqual([])
    expect(h.started('b')).toBe(1)
  })

  it('clears finished entries and keeps the ones still going', async () => {
    const h = harness()
    h.scheduler.start([file('done'), file('going'), file('bad.exe', 'application/x-msdownload'), file('refused')])
    h.job('done').resolve()
    await h.settle()
    h.job('refused').reject(new ApiError('no', { status: 400 }))
    await h.settle()
    h.scheduler.clearFinished()
    expect(h.states()).toEqual({ going: 'uploading' })
  })

  it('notifies subscribers with a new snapshot only when something changed, and stops after dispose', async () => {
    const h = harness()
    const listener = vi.fn()
    const unsubscribe = h.scheduler.subscribe(listener)
    const before = h.scheduler.getSnapshot()
    expect(h.scheduler.getSnapshot()).toBe(before)
    h.scheduler.start([file('a'), file('b'), file('c')])
    expect(listener).toHaveBeenCalled()
    expect(h.scheduler.getSnapshot()).not.toBe(before)
    unsubscribe()
    listener.mockClear()

    const signal = h.job('a').signal
    h.job('b').reject(new UploadPartError(1, null, 'up-b'))
    await h.settle()
    h.scheduler.dispose()
    expect(signal.aborted).toBe(true)
    expect(h.onlineListeners.size).toBe(0)
    h.advance(10_000)
    h.setOnline(true)
    expect(h.started('b')).toBe(1)
    expect(h.started('c')).toBe(1)
    expect(listener).not.toHaveBeenCalled()
  })

  it('works with real timers and no network information', async () => {
    vi.useFakeTimers()
    try {
      let attempts = 0
      const scheduler = new UploadScheduler({
        retryDelaysMs: [50],
        upload: async () => {
          attempts += 1
          if (attempts === 1) throw new UploadPartError(1, null, 'up-1')
        }
      })
      scheduler.start([file('a')])
      await vi.advanceTimersByTimeAsync(0)
      expect(scheduler.getSnapshot()[0]?.state).toBe('waiting')
      await vi.advanceTimersByTimeAsync(50)
      expect(scheduler.getSnapshot()[0]?.state).toBe('done')
      scheduler.dismiss(scheduler.getSnapshot()[0]?.key ?? '')
      scheduler.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('@m1.4 C-2.3 uploads that outlive the app', () => {
  const progress = (uploadId: string, uploadedBytes = 0) => ({ uploadId, uploadedBytes, totalBytes: 100 })

  it('reports an upload once the server has opened it, and again when it is in the library', async () => {
    const { scheduler, job, settle, onSessionStart, onSessionEnd } = harness()
    const candidate = file('a.png')
    scheduler.start([candidate], { projectId: 'p-1' })

    expect(onSessionStart).not.toHaveBeenCalled()
    job('a.png').onProgress(progress('up-1'))
    job('a.png').onProgress(progress('up-1', 50))
    expect(onSessionStart).toHaveBeenCalledTimes(1)
    expect(onSessionStart).toHaveBeenCalledWith({ uploadId: 'up-1', candidate, destination: { projectId: 'p-1' } })
    expect(onSessionEnd).not.toHaveBeenCalled()

    job('a.png').resolve()
    await settle()
    expect(onSessionEnd.mock.calls).toEqual([['up-1']])
  })

  it('continues an upload from before the restart under its id, without reporting it as new', async () => {
    const { scheduler, job, item, settle, onSessionStart, onSessionEnd, onDone } = harness()
    scheduler.resume([
      { uploadId: 'up-9', candidate: file('clip.mov', 'video/quicktime'), destination: { tagIds: ['t'] } }
    ])

    expect(item('clip.mov')).toMatchObject({ state: 'uploading', resumeUploadId: 'up-9' })
    expect(job('clip.mov')).toMatchObject({ resumeUploadId: 'up-9', destination: { tagIds: ['t'] } })
    job('clip.mov').onProgress(progress('up-9', 100))
    job('clip.mov').resolve()
    await settle()

    expect(onSessionStart).not.toHaveBeenCalled()
    expect(onSessionEnd.mock.calls).toEqual([['up-9']])
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(item('clip.mov')?.state).toBe('done')
  })

  it('keeps an upload that failed for now, and lets go of it when the user removes it', async () => {
    const { scheduler, job, item, settle, onSessionEnd } = harness({ retryDelaysMs: [] })
    scheduler.start([file('a.png')])
    job('a.png').onProgress(progress('up-1'))
    job('a.png').reject(new UploadPartError(1, null, 'up-1'))
    await settle()

    expect(item('a.png')?.state).toBe('failed')
    expect(onSessionEnd).not.toHaveBeenCalled()

    scheduler.dismiss(item('a.png')?.key ?? '')
    expect(onSessionEnd.mock.calls).toEqual([['up-1']])
  })

  it('lets go of an upload the server refuses, and of a lost session before starting over', async () => {
    const { scheduler, job, settle, onSessionStart, onSessionEnd } = harness()
    scheduler.resume([
      { uploadId: 'up-refused', candidate: file('a.png'), destination: {} },
      { uploadId: 'up-gone', candidate: file('b.png'), destination: {} }
    ])
    job('a.png').reject(new ApiError('forbidden', { status: 403 }))
    job('b.png').reject(new ApiError('gone', { status: 404 }))
    await settle()

    expect(onSessionEnd.mock.calls).toEqual([['up-refused'], ['up-gone']])
    expect(onSessionStart).not.toHaveBeenCalled()
  })

  it('does not let go of uploads when it is torn down, so the next start can continue them', async () => {
    const { scheduler, job, onSessionEnd } = harness()
    scheduler.start([file('a.png')])
    job('a.png').onProgress(progress('up-1'))

    scheduler.dispose()

    expect(job('a.png').signal.aborted).toBe(true)
    expect(onSessionEnd).not.toHaveBeenCalled()
  })

  it('lets go of failed uploads when finished entries are cleared', async () => {
    const { scheduler, job, settle, onSessionEnd } = harness({ retryDelaysMs: [] })
    scheduler.start([file('a.png')])
    job('a.png').onProgress(progress('up-1'))
    job('a.png').reject(new UploadPartError(1, null, 'up-1'))
    await settle()

    scheduler.clearFinished()

    expect(onSessionEnd.mock.calls).toEqual([['up-1']])
  })
})
