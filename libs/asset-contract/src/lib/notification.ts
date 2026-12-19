import type { JobType } from './job'

import { z } from 'zod'

import { jobTypeSchema } from './job'
import { cursorPageReqSchema, cursorPageResSchema, idSchema, isoDateSchema } from './shared'

/** A job reached `succeeded` or `failed` for good; the notify queue decides whether to tell its owner. */
export const JOB_FINISHED_EVENT = 'job.finished' as const

export const JOB_FINISHED_STATUSES = ['succeeded', 'failed'] as const
export const jobFinishedStatusSchema = z.enum(JOB_FINISHED_STATUSES)
export type JobFinishedStatus = z.infer<typeof jobFinishedStatusSchema>

export const jobFinishedPayloadSchema = z.object({
  jobId: idSchema,
  type: jobTypeSchema,
  status: jobFinishedStatusSchema
})
export type JobFinishedPayload = z.infer<typeof jobFinishedPayloadSchema>

/**
 * Jobs a person starts and then walks away from: a link shared from the phone, a video saved by the
 * extension. Jobs that run right behind an upload the person is watching are not announced.
 */
export const NOTIFY_JOB_TYPES: readonly JobType[] = ['ingest.url', 'ingest.web', 'ingest.video']

export const NOTIFICATION_KINDS = ['job.succeeded', 'job.failed'] as const
export const notificationKindSchema = z.enum(NOTIFICATION_KINDS)
export type NotificationKind = z.infer<typeof notificationKindSchema>

export const NOTIFICATION_TITLE_MAX_LENGTH = 200

export const notificationSchema = z.object({
  id: idSchema,
  kind: notificationKindSchema,
  jobId: idSchema,
  jobType: jobTypeSchema,
  /** The asset the job made or worked on; null when it never got that far or the asset is gone. */
  assetId: idSchema.nullable(),
  /** What the notification is about, as it was named when the job finished: an asset title or a link. */
  title: z.string().nullable(),
  /** The job's error code for `job.failed`. */
  errorCode: z.string().nullable(),
  readAt: isoDateSchema.nullable(),
  createdAt: isoDateSchema
})
export type Notification = z.infer<typeof notificationSchema>

export const listNotificationsReqSchema = cursorPageReqSchema
export type ListNotificationsReq = z.infer<typeof listNotificationsReqSchema>

export const listNotificationsResSchema = cursorPageResSchema(notificationSchema).extend({
  /** Unread notifications of this person in this organization, across all pages. */
  unread: z.number().int().nonnegative()
})
export type ListNotificationsRes = z.infer<typeof listNotificationsResSchema>

/** Without `ids`, everything unread is marked read. */
export const markNotificationsReadReqSchema = z.strictObject({
  ids: z.array(idSchema).min(1).max(100).optional()
})
export type MarkNotificationsReadReq = z.infer<typeof markNotificationsReadReqSchema>

export const markNotificationsReadResSchema = z.object({ unread: z.number().int().nonnegative() })
export type MarkNotificationsReadRes = z.infer<typeof markNotificationsReadResSchema>

export const PUSH_PLATFORMS = ['ios', 'android'] as const
export const pushPlatformSchema = z.enum(PUSH_PLATFORMS)
export type PushPlatform = z.infer<typeof pushPlatformSchema>

export const PUSH_LOCALES = ['en', 'zh'] as const
export type PushLocale = (typeof PUSH_LOCALES)[number]

/** The language a push is written in for a device: Chinese for any `zh` locale, English otherwise. */
export function pushLocaleOf(locale: string | null | undefined): PushLocale {
  return locale?.trim().toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

const pushTokenSchema = z.string().trim().min(1).max(512)

/** A phone tells the server where to reach it; sent again on every launch, so it also refreshes the row. */
export const registerPushDeviceReqSchema = z.strictObject({
  token: pushTokenSchema,
  platform: pushPlatformSchema,
  /** The device's language tag, such as `zh-Hans-CN`; decides the language of its pushes. */
  locale: z.string().trim().min(2).max(35).optional()
})
export type RegisterPushDeviceReq = z.infer<typeof registerPushDeviceReqSchema>

export const removePushDeviceReqSchema = z.strictObject({ token: pushTokenSchema })
export type RemovePushDeviceReq = z.infer<typeof removePushDeviceReqSchema>

export const pushDeviceResSchema = z.object({ registered: z.boolean() })
export type PushDeviceRes = z.infer<typeof pushDeviceResSchema>
