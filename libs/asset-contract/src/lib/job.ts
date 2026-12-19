import { z } from 'zod'

import { cursorPageReqSchema, cursorPageResSchema, idSchema, isoDateSchema } from './shared'

/**
 * Worker queue groups. One worker image consumes the groups named in its environment,
 * so CPU-heavy media work never starves AI calls or publishing.
 */
export const JOB_QUEUES = ['media', 'ai', 'flow', 'ingest', 'publish', 'index', 'notify'] as const
export const jobQueueSchema = z.enum(JOB_QUEUES)
export type JobQueue = z.infer<typeof jobQueueSchema>

/** Job types are `<queue>.<action>`; the queue prefix decides which worker group runs them. */
export const JOB_TYPES = [
  'media.extract-metadata',
  'media.make-preview',
  'ingest.image',
  'ingest.web',
  'ingest.video',
  'ingest.url'
] as const
export const jobTypeSchema = z.enum(JOB_TYPES)
export type JobType = z.infer<typeof jobTypeSchema>

export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'canceled'] as const
export const jobStatusSchema = z.enum(JOB_STATUSES)
export type JobStatus = z.infer<typeof jobStatusSchema>

export const JOB_TERMINAL_STATUSES: readonly JobStatus[] = ['succeeded', 'failed', 'canceled']

export const jobErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string()
})
export type JobError = z.infer<typeof jobErrorSchema>

export const jobSchema = z.object({
  id: idSchema,
  type: jobTypeSchema,
  status: jobStatusSchema,
  /** 0 to 100. */
  progress: z.number().int().min(0).max(100),
  assetId: idSchema.nullable(),
  /** Title of the asset the job works on, for lists that name it; null when it has none or it is gone. */
  assetTitle: z.string().nullable(),
  parentRunId: idSchema.nullable(),
  attempts: z.number().int().nonnegative(),
  error: jobErrorSchema.nullable(),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema,
  startedAt: isoDateSchema.nullable(),
  finishedAt: isoDateSchema.nullable()
})
export type Job = z.infer<typeof jobSchema>

export const listJobsReqSchema = cursorPageReqSchema.extend({
  status: jobStatusSchema.optional(),
  assetId: idSchema.optional()
})
export type ListJobsReq = z.infer<typeof listJobsReqSchema>

export const listJobsResSchema = cursorPageResSchema(jobSchema)
export type ListJobsRes = z.infer<typeof listJobsResSchema>

export function jobQueueOf(type: JobType): JobQueue {
  return jobQueueSchema.parse(type.split('.')[0])
}

/** RabbitMQ queue a worker consumes for one queue group, e.g. `jobs.media`. Also the routing key for re-delivery. */
export function jobQueueName(queue: JobQueue): string {
  return `jobs.${queue}`
}

/** Business events that start work in a queue group; each is bound to that group's queue. */
export const JOB_QUEUE_TRIGGERS: Readonly<Record<JobQueue, readonly string[]>> = {
  media: ['asset.created'],
  ai: [],
  flow: [],
  ingest: [],
  publish: [],
  index: ['doc.changed'],
  notify: ['job.finished']
}

export function isJobTerminal(status: JobStatus): boolean {
  return JOB_TERMINAL_STATUSES.includes(status)
}

const TRANSITIONS: Readonly<Record<JobStatus, readonly JobStatus[]>> = {
  queued: ['running', 'canceled', 'failed'],
  // running -> queued is a retry after a failed attempt.
  running: ['succeeded', 'failed', 'canceled', 'queued'],
  succeeded: [],
  failed: ['queued'],
  canceled: []
}

export function canTransitionJob(from: JobStatus, to: JobStatus): boolean {
  return TRANSITIONS[from].includes(to)
}
