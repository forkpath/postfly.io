import { z } from 'zod'

import { colorSchema, idSchema, isoDateSchema } from './shared'

export const PROJECT_NAME_MAX_LENGTH = 80

export const projectSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(PROJECT_NAME_MAX_LENGTH),
  color: colorSchema.nullable(),
  sortOrder: z.number().int(),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema
})
export type Project = z.infer<typeof projectSchema>

export const createProjectReqSchema = z.strictObject({
  name: z.string().trim().min(1).max(PROJECT_NAME_MAX_LENGTH),
  color: colorSchema.nullable().optional()
})
export type CreateProjectReq = z.infer<typeof createProjectReqSchema>

export const updateProjectReqSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(PROJECT_NAME_MAX_LENGTH),
    color: colorSchema.nullable(),
    sortOrder: z.number().int()
  })
  .partial()
  .refine(value => Object.keys(value).length > 0, 'Provide at least one field to update')
export type UpdateProjectReq = z.infer<typeof updateProjectReqSchema>

export const listProjectsResSchema = z.object({ items: z.array(projectSchema) })
export type ListProjectsRes = z.infer<typeof listProjectsResSchema>
