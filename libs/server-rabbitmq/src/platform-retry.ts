export interface PlatformRetryQueue {
  readonly name: string
  readonly delayMs: number
}

// Every message in a queue has the same TTL. A shorter retry therefore cannot
// expire behind a longer lease/backoff at the head of that queue.
export const PLATFORM_RETRY_QUEUES: readonly PlatformRetryQueue[] = [
  1000, 2000, 5000, 10000, 20000, 30000, 60000, 120000, 360000
].map(delayMs => ({ name: `platform.smoke.retry.${delayMs}`, delayMs }))

export function platformRetryQueue(delayMs: number): PlatformRetryQueue {
  if (!Number.isFinite(delayMs) || delayMs <= 0) throw new RangeError('Retry delay must be positive and finite')
  const queue = PLATFORM_RETRY_QUEUES.find(candidate => candidate.delayMs >= delayMs)
  if (!queue) throw new RangeError('Retry delay exceeds the supported maximum of 360000ms')
  return queue
}

/**
 * Job queues share one set of delay queues instead of one set per queue.
 * A retry is published to JOB_RETRY_EXCHANGE as `<delayMs>.<queue>`; the delay queue that
 * matches `<delayMs>.#` holds it for its TTL and dead-letters it, routing key unchanged, to the
 * platform event exchange, where the work queue is bound to every `<delayMs>.<queue>` key.
 */
export const JOB_RETRY_EXCHANGE = 'platform.jobs.retry.v1' as const

export const JOB_RETRY_QUEUES: readonly PlatformRetryQueue[] = PLATFORM_RETRY_QUEUES.map(({ delayMs }) => ({
  name: `jobs.retry.${delayMs}`,
  delayMs
}))

export interface JobRetryRoute {
  readonly exchange: typeof JOB_RETRY_EXCHANGE
  readonly routingKey: string
  readonly delayMs: number
}

export function jobRetryRoute(queue: string, delayMs: number): JobRetryRoute {
  const { delayMs: rounded } = platformRetryQueue(delayMs)
  return { exchange: JOB_RETRY_EXCHANGE, routingKey: `${rounded}.${queue}`, delayMs: rounded }
}

/** Every routing key a job queue must be bound to on the platform event exchange to receive its retries. */
export function jobRetryBindings(queue: string): string[] {
  return JOB_RETRY_QUEUES.map(({ delayMs }) => `${delayMs}.${queue}`)
}
