import { z } from 'zod'

import { actorIdSchema, cursorPageReqSchema, cursorPageResSchema, idSchema, isoDateSchema } from './shared'

export const ASSET_TYPES = ['image', 'video', 'audio', 'doc'] as const
export const assetTypeSchema = z.enum(ASSET_TYPES)
export type AssetType = z.infer<typeof assetTypeSchema>

/** Page titles are kept for reference only, so a long one is cut rather than refused. */
export const ASSET_SOURCE_TITLE_MAX_LENGTH = 300

/** Where an asset entered the library. */
export const ASSET_SOURCES = ['upload', 'extension', 'share', 'capture', 'feed'] as const
export const assetSourceSchema = z.enum(ASSET_SOURCES)
export type AssetSource = z.infer<typeof assetSourceSchema>

/** processing: stored, ingest job still running. ready: usable. failed: ingest gave up. */
export const ASSET_STATUSES = ['processing', 'ready', 'failed'] as const
export const assetStatusSchema = z.enum(ASSET_STATUSES)
export type AssetStatus = z.infer<typeof assetStatusSchema>

/** original: the uploaded file. rendition: a transcode. derived: a crop, edit or AI result. */
export const ASSET_VERSION_KINDS = ['original', 'rendition', 'derived'] as const
export const assetVersionKindSchema = z.enum(ASSET_VERSION_KINDS)
export type AssetVersionKind = z.infer<typeof assetVersionKindSchema>

export const ASSET_TITLE_MAX_LENGTH = 200

export const assetVersionSchema = z.object({
  id: idSchema,
  assetId: idSchema,
  kind: assetVersionKindSchema,
  mime: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  params: z.record(z.string(), z.unknown()).nullable(),
  createdByJobId: idSchema.nullable(),
  createdAt: isoDateSchema
})
export type AssetVersion = z.infer<typeof assetVersionSchema>

export const assetSchema = z.object({
  id: idSchema,
  type: assetTypeSchema,
  title: z.string().min(1).max(ASSET_TITLE_MAX_LENGTH),
  projectId: idSchema.nullable(),
  source: assetSourceSchema,
  sourceUrl: z.string().url().nullable(),
  /** Title of the page the asset was collected from, when it came from one. */
  sourceTitle: z.string().nullable(),
  status: assetStatusSchema,
  mime: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  tagIds: z.array(idSchema),
  /** The earlier asset in the organization that holds the same file, when the ingest job found one. */
  duplicateOfId: idSchema.nullable(),
  /** Signed, short-lived URL of the WebP thumbnail (waveform for audio); null until it is drawn. */
  thumbnailUrl: z.string().url().nullable(),
  /** Set while the asset is in the trash; null otherwise. */
  deletedAt: isoDateSchema.nullable(),
  createdBy: actorIdSchema,
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema
})
export type Asset = z.infer<typeof assetSchema>

export const assetDetailSchema = assetSchema.extend({
  versions: z.array(assetVersionSchema)
})
export type AssetDetail = z.infer<typeof assetDetailSchema>

export const DOWNLOAD_DISPOSITIONS = ['attachment', 'inline'] as const

/** `inline` asks the browser to show the file (previews); `attachment` to save it. */
export const versionDownloadReqSchema = z.strictObject({
  disposition: z.enum(DOWNLOAD_DISPOSITIONS).default('attachment')
})
export type VersionDownloadReq = z.infer<typeof versionDownloadReqSchema>

/** A signed URL that reads one version's file straight from storage until `expiresAt`. */
export const versionDownloadResSchema = z.object({ url: z.string().url(), expiresAt: isoDateSchema })
export type VersionDownloadRes = z.infer<typeof versionDownloadResSchema>

/** Days an asset stays in the trash before it is purged for good. */
export const TRASH_RETENTION_DAYS = 30

/** Most assets one batch request may touch. */
export const ASSET_BATCH_MAX = 200

/** Matches assets that belong to no project. */
export const NO_PROJECT = 'none'

/** A query-string list: `a,b,c` or a repeated parameter. */
function csv<TItem extends z.ZodTypeAny>(item: TItem, max: number) {
  return z.preprocess(
    value => (typeof value === 'string' ? value.split(',').filter(part => part.length > 0) : value),
    z.array(item).min(1).max(max)
  )
}

/**
 * The Library filter. Every condition narrows the result; tags are combined with AND.
 * `createdFrom` is inclusive and `createdTo` exclusive, both in UTC.
 */
export const assetFilterSchema = z.strictObject({
  types: csv(assetTypeSchema, ASSET_TYPES.length).optional(),
  projectId: z.union([idSchema, z.literal(NO_PROJECT)]).optional(),
  tagIds: csv(idSchema, 20).optional(),
  createdFrom: isoDateSchema.optional(),
  createdTo: isoDateSchema.optional(),
  /** Case-insensitive match on the title. */
  q: z.string().trim().min(1).max(200).optional()
})
export type AssetFilter = z.infer<typeof assetFilterSchema>

export const listAssetsReqSchema = cursorPageReqSchema.extend({
  ...assetFilterSchema.shape,
  /** Kept for M0 clients; same as a one-item `types` / `tagIds`. */
  type: assetTypeSchema.optional(),
  tagId: idSchema.optional(),
  /** true lists the trash instead of the library. */
  trashed: z
    .enum(['true', 'false'])
    .transform(value => value === 'true')
    .optional()
})
export type ListAssetsReq = z.infer<typeof listAssetsReqSchema>

export const assetBatchActionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('move'), projectId: idSchema.nullable() }),
  z.strictObject({ type: z.literal('addTags'), tagIds: z.array(idSchema).min(1).max(20) }),
  z.strictObject({ type: z.literal('removeTags'), tagIds: z.array(idSchema).min(1).max(20) }),
  z.strictObject({ type: z.literal('trash') }),
  z.strictObject({ type: z.literal('restore') }),
  /** Removes trashed assets and their files for good. */
  z.strictObject({ type: z.literal('purge') })
])
export type AssetBatchAction = z.infer<typeof assetBatchActionSchema>

export const assetBatchReqSchema = z.strictObject({
  ids: z.array(idSchema).min(1).max(ASSET_BATCH_MAX),
  action: assetBatchActionSchema
})
export type AssetBatchReq = z.infer<typeof assetBatchReqSchema>

/** `ids` are the assets the action applied to; ids that were missing or in the wrong state are left out. */
export const assetBatchResSchema = z.object({ ids: z.array(idSchema) })
export type AssetBatchRes = z.infer<typeof assetBatchResSchema>

export const listAssetsResSchema = cursorPageResSchema(assetSchema)
export type ListAssetsRes = z.infer<typeof listAssetsResSchema>

export const updateAssetReqSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(ASSET_TITLE_MAX_LENGTH),
    projectId: idSchema.nullable(),
    tagIds: z.array(idSchema).max(50)
  })
  .partial()
  .refine(value => Object.keys(value).length > 0, 'Provide at least one field to update')
export type UpdateAssetReq = z.infer<typeof updateAssetReqSchema>

const MIME_PREFIX_TO_TYPE: ReadonlyArray<readonly [string, AssetType]> = [
  ['image/', 'image'],
  ['video/', 'video'],
  ['audio/', 'audio']
]

const DOC_MIMES = new Set(['text/markdown', 'text/plain', 'text/html', 'text/x-markdown'])

/** Maps a MIME type to the asset type it is stored as, or null when v1 does not accept it. */
export function assetTypeFromMime(mime: string): AssetType | null {
  const normalized = mime.toLowerCase().replace(/;.*$/, '').trim()
  if (DOC_MIMES.has(normalized)) {
    return 'doc'
  }
  for (const [prefix, type] of MIME_PREFIX_TO_TYPE) {
    if (normalized.startsWith(prefix) && normalized.length > prefix.length) {
      return type
    }
  }
  return null
}
