import { z } from 'zod'

import { colorSchema, idSchema, isoDateSchema } from './shared'

export const TAG_NAME_MAX_LENGTH = 40

export const tagSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(TAG_NAME_MAX_LENGTH),
  color: colorSchema.nullable(),
  createdAt: isoDateSchema
})
export type Tag = z.infer<typeof tagSchema>

export const createTagReqSchema = z.strictObject({
  name: z.string().trim().min(1).max(TAG_NAME_MAX_LENGTH),
  color: colorSchema.nullable().optional()
})
export type CreateTagReq = z.infer<typeof createTagReqSchema>

export const updateTagReqSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(TAG_NAME_MAX_LENGTH),
    color: colorSchema.nullable()
  })
  .partial()
  .refine(value => Object.keys(value).length > 0, 'Provide at least one field to update')
export type UpdateTagReq = z.infer<typeof updateTagReqSchema>

export const listTagsResSchema = z.object({ items: z.array(tagSchema) })
export type ListTagsRes = z.infer<typeof listTagsResSchema>
