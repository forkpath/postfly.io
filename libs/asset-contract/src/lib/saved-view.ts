import { z } from 'zod'

import { ASSET_TYPES, assetTypeSchema, NO_PROJECT } from './asset'
import { idSchema, isoDateSchema } from './shared'

export const SAVED_VIEW_NAME_MAX_LENGTH = 60
export const SAVED_VIEW_MAX_PER_USER = 50

/** Relative ranges move with the clock, so "last 7 days" stays true tomorrow. */
export const SAVED_VIEW_RANGES = ['today', 'last7d', 'last30d', 'last90d'] as const
export const savedViewRangeSchema = z.enum(SAVED_VIEW_RANGES)
export type SavedViewRange = z.infer<typeof savedViewRangeSchema>

export const savedViewFilterSchema = z.strictObject({
  types: z.array(assetTypeSchema).min(1).max(ASSET_TYPES.length).optional(),
  projectId: z.union([idSchema, z.literal(NO_PROJECT)]).optional(),
  tagIds: z.array(idSchema).min(1).max(20).optional(),
  range: savedViewRangeSchema.optional(),
  createdFrom: isoDateSchema.optional(),
  createdTo: isoDateSchema.optional(),
  q: z.string().trim().min(1).max(200).optional()
})
export type SavedViewFilter = z.infer<typeof savedViewFilterSchema>

export const savedViewSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(SAVED_VIEW_NAME_MAX_LENGTH),
  filter: savedViewFilterSchema,
  sortOrder: z.number().int(),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema
})
export type SavedView = z.infer<typeof savedViewSchema>

export const createSavedViewReqSchema = z.strictObject({
  name: z.string().trim().min(1).max(SAVED_VIEW_NAME_MAX_LENGTH),
  filter: savedViewFilterSchema
})
export type CreateSavedViewReq = z.infer<typeof createSavedViewReqSchema>

export const updateSavedViewReqSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(SAVED_VIEW_NAME_MAX_LENGTH),
    filter: savedViewFilterSchema,
    sortOrder: z.number().int()
  })
  .partial()
  .refine(value => Object.keys(value).length > 0, 'Provide at least one field to update')
export type UpdateSavedViewReq = z.infer<typeof updateSavedViewReqSchema>

export const listSavedViewsResSchema = z.object({ items: z.array(savedViewSchema) })
export type ListSavedViewsRes = z.infer<typeof listSavedViewsResSchema>

const DAY_MS = 24 * 60 * 60 * 1000

/** Start of a relative range, counted back from `now`; `today` starts at UTC midnight. */
export function savedViewRangeStart(range: SavedViewRange, now: Date): Date {
  if (range === 'today') {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  }
  const days = range === 'last7d' ? 7 : range === 'last30d' ? 30 : 90
  return new Date(now.getTime() - days * DAY_MS)
}
