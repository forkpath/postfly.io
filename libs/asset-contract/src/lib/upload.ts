import { z } from 'zod'

import { ASSET_SOURCE_TITLE_MAX_LENGTH, ASSET_TITLE_MAX_LENGTH, assetSchema, assetSourceSchema } from './asset'
import { idSchema, isoDateSchema } from './shared'

const MIB = 1024 * 1024

/** S3 multipart limits: every part but the last is at least 5 MiB, at most 10,000 parts. */
export const UPLOAD_MIN_PART_SIZE = 5 * MIB
export const UPLOAD_MAX_PART_COUNT = 10_000
export const UPLOAD_DEFAULT_PART_SIZE = 8 * MIB
/** Hard ceiling for v1; per-plan limits are enforced on top of this from M2.3. */
export const UPLOAD_MAX_FILE_SIZE = 5 * 1024 * MIB
export const UPLOAD_FILENAME_MAX_LENGTH = 255
/** How many part URLs one request may ask for. */
export const UPLOAD_MAX_SIGNED_PARTS = 100

export interface UploadPlan {
  partSize: number
  partCount: number
}

/**
 * Picks the smallest part size that keeps the upload within S3's part-count limit.
 *
 * `singlePart` plans the whole file as one part. A phone hands the file to the operating system
 * to send in the background (it cannot hand over a slice), and one request is what the system
 * keeps going while the app is suspended. Every file within `UPLOAD_MAX_FILE_SIZE` fits in one
 * S3 part.
 */
export function planUploadParts(sizeBytes: number, options: { singlePart?: boolean } = {}): UploadPlan {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
    throw new RangeError('sizeBytes must be a positive integer')
  }
  if (options.singlePart) {
    if (sizeBytes > UPLOAD_MAX_FILE_SIZE) throw new RangeError('sizeBytes is over the single-part limit')
    return { partSize: sizeBytes, partCount: 1 }
  }
  let partSize = UPLOAD_DEFAULT_PART_SIZE
  while (Math.ceil(sizeBytes / partSize) > UPLOAD_MAX_PART_COUNT) {
    partSize *= 2
  }
  return { partSize, partCount: Math.ceil(sizeBytes / partSize) }
}

/** Byte range [start, end) of a 1-based part. */
export function uploadPartRange(
  sizeBytes: number,
  partSize: number,
  partNumber: number
): { start: number; end: number } {
  const partCount = Math.ceil(sizeBytes / partSize)
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > partCount) {
    throw new RangeError(`partNumber must be between 1 and ${partCount}`)
  }
  const start = (partNumber - 1) * partSize
  return { start, end: Math.min(start + partSize, sizeBytes) }
}

/** Keeps the name readable in the object key while removing path separators and control characters. */
export function sanitizeUploadFilename(filename: string): string {
  const cleaned = filename
    .replace(/^[\s\S]*[\\/]/, '')
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
  return cleaned.slice(0, UPLOAD_FILENAME_MAX_LENGTH) || 'file'
}

const partNumberSchema = z.number().int().min(1).max(UPLOAD_MAX_PART_COUNT)

export const signedUploadPartSchema = z.object({
  partNumber: partNumberSchema,
  url: z.string().url()
})
export type SignedUploadPart = z.infer<typeof signedUploadPartSchema>

export const uploadedPartSchema = z.object({
  partNumber: partNumberSchema,
  etag: z.string().min(1),
  sizeBytes: z.number().int().positive()
})
export type UploadedPart = z.infer<typeof uploadedPartSchema>

export const createUploadReqSchema = z.strictObject({
  filename: z.string().min(1).max(UPLOAD_FILENAME_MAX_LENGTH),
  mime: z.string().min(1).max(255),
  sizeBytes: z.number().int().positive().max(UPLOAD_MAX_FILE_SIZE),
  title: z.string().trim().min(1).max(ASSET_TITLE_MAX_LENGTH).optional(),
  projectId: idSchema.nullable().optional(),
  tagIds: z.array(idSchema).max(50).optional(),
  source: assetSourceSchema.default('upload'),
  /** The web page the file was collected from. Shown as a link, so only web addresses are taken. */
  sourceUrl: z
    .string()
    .url()
    .refine(url => /^https?:\/\//i.test(url), 'Only http and https addresses can be a source')
    .optional(),
  /** Title of the page the file was collected from; cut to the limit rather than refused. */
  sourceTitle: z
    .string()
    .trim()
    .transform(title => title.slice(0, ASSET_SOURCE_TITLE_MAX_LENGTH))
    .optional(),
  /** true sends the whole file as one part (see `planUploadParts`); the default is 8 MiB parts. */
  singlePart: z.boolean().optional()
})
export type CreateUploadReq = z.input<typeof createUploadReqSchema>

export const uploadSessionSchema = z.object({
  uploadId: idSchema,
  assetId: idSchema,
  partSize: z.number().int().positive(),
  partCount: partNumberSchema,
  expiresAt: isoDateSchema
})
export type UploadSession = z.infer<typeof uploadSessionSchema>

/** Request body for both signing more parts and resuming after an interruption. */
export const signUploadPartsReqSchema = z.strictObject({
  partNumbers: z.array(partNumberSchema).min(1).max(UPLOAD_MAX_SIGNED_PARTS)
})
export type SignUploadPartsReq = z.infer<typeof signUploadPartsReqSchema>

export const signUploadPartsResSchema = z.object({
  parts: z.array(signedUploadPartSchema)
})
export type SignUploadPartsRes = z.infer<typeof signUploadPartsResSchema>

/** What a client needs to resume: the plan plus the parts object storage already holds. */
export const uploadStatusResSchema = uploadSessionSchema.extend({
  uploadedParts: z.array(uploadedPartSchema)
})
export type UploadStatusRes = z.infer<typeof uploadStatusResSchema>

export const completeUploadReqSchema = z.strictObject({
  parts: z
    .array(z.strictObject({ partNumber: partNumberSchema, etag: z.string().min(1) }))
    .min(1)
    .max(UPLOAD_MAX_PART_COUNT)
    .refine(parts => new Set(parts.map(part => part.partNumber)).size === parts.length, 'Part numbers must be unique')
})
export type CompleteUploadReq = z.infer<typeof completeUploadReqSchema>

export const completeUploadResSchema = z.object({
  asset: assetSchema,
  jobId: idSchema
})
export type CompleteUploadRes = z.infer<typeof completeUploadResSchema>

/** Object key layout: org/{orgId}/asset/{assetId}/{versionId}/{filename}. Originals are immutable. */
export function assetStorageKey(input: {
  organizationId: string
  assetId: string
  versionId: string
  filename: string
}): string {
  for (const segment of [input.organizationId, input.assetId, input.versionId]) {
    if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
      throw new RangeError('Storage key segments may only contain letters, digits, "_" and "-"')
    }
  }
  return `org/${input.organizationId}/asset/${input.assetId}/${input.versionId}/${sanitizeUploadFilename(input.filename)}`
}
