import { z } from 'zod'

import { assetTypeSchema } from './asset'

export const usageByTypeSchema = z.object({
  type: assetTypeSchema,
  /** Assets of this type that are not in the trash. */
  count: z.number().int().nonnegative(),
  /** Bytes stored for this type: originals and every file made from them, the trash included. */
  bytes: z.number().int().nonnegative()
})
export type UsageByType = z.infer<typeof usageByTypeSchema>

/** What an organization keeps in Postfly. Storage counts what is actually stored, so the trash is part of it. */
export const usageSchema = z.object({
  assetCount: z.number().int().nonnegative(),
  trashedCount: z.number().int().nonnegative(),
  storageBytes: z.number().int().nonnegative(),
  /** One entry per asset type, always all of them, in the order of ASSET_TYPES. */
  byType: z.array(usageByTypeSchema)
})
export type Usage = z.infer<typeof usageSchema>
