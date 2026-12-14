import { describe, expect, it } from 'vitest'

import { JOB_RETRY_QUEUES, jobRetryBindings, jobRetryRoute, platformRetryQueue } from './platform-retry'

describe('platform retry timing', () => {
  it('rounds up without dispatching earlier than the requested backoff', () => {
    expect(platformRetryQueue(4000)).toEqual({ name: 'platform.smoke.retry.5000', delayMs: 5000 })
    expect(platformRetryQueue(5000).delayMs).toBe(5000)
    expect(platformRetryQueue(6000).delayMs).toBe(10000)
    expect(platformRetryQueue(360000).delayMs).toBe(360000)
  })

  it('separates a short retry from a long active lease', () => {
    expect(platformRetryQueue(5000).name).not.toBe(platformRetryQueue(30000).name)
  })

  it('rejects unsupported delays instead of silently retrying too early', () => {
    for (const delay of [0, -1, NaN, Infinity, 360001]) expect(() => platformRetryQueue(delay)).toThrow(RangeError)
  })

  it('routes job retries through shared delay queues back to the queue they came from', () => {
    expect(jobRetryRoute('jobs.media', 4000)).toEqual({
      exchange: 'platform.jobs.retry.v1',
      routingKey: '5000.jobs.media',
      delayMs: 5000
    })
    expect(JOB_RETRY_QUEUES.map(queue => queue.name)).toContain('jobs.retry.5000')
    // The work queue must be bound to every key a delay queue can dead-letter with.
    expect(jobRetryBindings('jobs.media')).toEqual(JOB_RETRY_QUEUES.map(queue => `${queue.delayMs}.jobs.media`))
    expect(jobRetryBindings('jobs.media')).toContain(jobRetryRoute('jobs.media', 360000).routingKey)
    expect(() => jobRetryRoute('jobs.media', 0)).toThrow(RangeError)
  })
})
