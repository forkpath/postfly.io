import { z } from 'zod'

/** Prisma cuid ids and Better Auth ids are opaque strings; keep the check to shape, not format. */
export const idSchema = z.string().min(1).max(64)

export const isoDateSchema = z.string().datetime({ offset: true })

/** Hex colours picked from the design-system palette; stored as #RRGGBB. */
export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/)

export const cursorPageReqSchema = z.object({
  cursor: z.string().min(1).optional(),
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
