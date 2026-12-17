import { z } from 'zod'

/** Ids of content rows (assets, versions, projects, tags, jobs, uploads) are UUIDs minted by the server. */
export const idSchema = z.uuid()

/** Better Auth user and organization ids are opaque strings; check shape, not format. */
export const actorIdSchema = z.string().min(1).max(128)

export const isoDateSchema = z.iso.datetime()

/** The organization in the path only selects a scope; membership is verified on every request. */
export const organizationParamsSchema = z.strictObject({ organizationId: actorIdSchema })
export type OrganizationParams = z.infer<typeof organizationParamsSchema>

export const entityParamsSchema = organizationParamsSchema.extend({ id: idSchema })
export type EntityParams = z.infer<typeof entityParamsSchema>

export const versionParamsSchema = entityParamsSchema.extend({ versionId: idSchema })
export type VersionParams = z.infer<typeof versionParamsSchema>

/** Hex colours picked from the design-system palette; stored as #RRGGBB. */
export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/)

export const cursorPageReqSchema = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50)
})

export function cursorPageResSchema<TItem extends z.ZodTypeAny>(item: TItem) {
  return z.object({
    items: z.array(item),
    nextCursor: z.string().nullable()
  })
}

export interface CursorPage<TItem> {
  items: TItem[]
  nextCursor: string | null
}
