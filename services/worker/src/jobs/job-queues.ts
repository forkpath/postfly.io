import type { JobQueue } from '@libs/asset-contract'

import { JOB_QUEUES } from '@libs/asset-contract'

/**
 * WORKER_QUEUES picks the queue groups this process consumes: unset or `all` means every group,
 * `none` means none (a scheduler-only process), otherwise a comma-separated list such as `media,ai`.
 */
export function enabledJobQueues(value = process.env['WORKER_QUEUES']): JobQueue[] {
  const raw = (value ?? '').trim().toLowerCase()
  if (!raw || raw === 'all') return [...JOB_QUEUES]
  if (raw === 'none') return []
  const requested = raw.split(',').map(item => item.trim())
  const unknown = requested.filter(item => !(JOB_QUEUES as readonly string[]).includes(item))
  if (unknown.length > 0) throw new Error(`WORKER_QUEUES has unknown queue groups: ${unknown.join(', ')}`)
  return JOB_QUEUES.filter(queue => requested.includes(queue))
}

/** WORKER_SCHEDULER=false turns the re-delivery sweep off for processes that only consume. */
export function schedulerEnabled(value = process.env['WORKER_SCHEDULER']): boolean {
  return (value ?? 'true').trim().toLowerCase() !== 'false'
}
