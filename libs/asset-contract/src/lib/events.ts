import { z } from 'zod'

import { assetSourceSchema, assetTypeSchema } from './asset'
import { jobErrorSchema, jobStatusSchema, jobTypeSchema } from './job'
import { idSchema } from './shared'

/**
 * Business events travel in the platform EventEnvelopeV1; the envelope carries the actor
 * (userId and organizationId), so payloads never repeat ownership.
 */
export const ASSET_CREATED_EVENT = 'asset.created' as const
export const JOB_UPDATED_EVENT = 'job.updated' as const
/** Re-delivery of a job that is still queued; routed straight to the job's queue. */
export const JOB_DISPATCH_EVENT = 'job.dispatch' as const

export const assetCreatedPayloadSchema = z.object({
  assetId: idSchema,
  versionId: idSchema,
  jobId: idSchema,
  type: assetTypeSchema,
  source: assetSourceSchema,
  projectId: idSchema.nullable()
})
export type AssetCreatedPayload = z.infer<typeof assetCreatedPayloadSchema>

export const jobUpdatedPayloadSchema = z.object({
  jobId: idSchema,
  type: jobTypeSchema,
  status: jobStatusSchema,
  progress: z.number().int().min(0).max(100),
  assetId: idSchema.nullable(),
  error: jobErrorSchema.nullable()
})
export type JobUpdatedPayload = z.infer<typeof jobUpdatedPayloadSchema>

/** The stored text of a document changed; the worker re-reads it for word count and search. */
export const DOC_CHANGED_EVENT = 'doc.changed' as const

export const docChangedPayloadSchema = z.object({ docId: idSchema })
export type DocChangedPayload = z.infer<typeof docChangedPayloadSchema>

export const jobDispatchPayloadSchema = z.object({ jobId: idSchema })
export type JobDispatchPayload = z.infer<typeof jobDispatchPayloadSchema>

/** Realtime channels pulse fans events out to; a client only ever joins its own. */
export function userChannel(userId: string): string {
  return `user:${userId}`
}

export function organizationChannel(organizationId: string): string {
  return `org:${organizationId}`
}
