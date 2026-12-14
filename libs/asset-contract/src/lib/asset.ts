import { z } from 'zod'

import { actorIdSchema, cursorPageReqSchema, cursorPageResSchema, idSchema, isoDateSchema } from './shared'

export const ASSET_TYPES = ['image', 'video', 'audio', 'doc'] as const
export const assetTypeSchema = z.enum(ASSET_TYPES)
export type AssetType = z.infer<typeof assetTypeSchema>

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
  status: assetStatusSchema,
  mime: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  tagIds: z.array(idSchema),
  createdBy: actorIdSchema,
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema
})
export type Asset = z.infer<typeof assetSchema>

export const assetDetailSchema = assetSchema.extend({
  versions: z.array(assetVersionSchema)
})
export type AssetDetail = z.infer<typeof assetDetailSchema>

export const listAssetsReqSchema = cursorPageReqSchema.extend({
  type: assetTypeSchema.optional(),
  projectId: idSchema.optional(),
  tagId: idSchema.optional()
})
export type ListAssetsReq = z.infer<typeof listAssetsReqSchema>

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
