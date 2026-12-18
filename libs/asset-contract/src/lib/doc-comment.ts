import { z } from 'zod'

import { actorIdSchema, entityParamsSchema, idSchema, isoDateSchema } from './shared'

/**
 * Comments on a document. A thread is anchored to a stretch of text by a mark that carries the
 * thread's id; the thread and its comments are stored apart from the text.
 */
export const DOC_COMMENT_BODY_MAX_LENGTH = 2000
/** The start of the text a thread was started on is kept with it, to recognise it later. */
export const DOC_COMMENT_QUOTE_MAX_LENGTH = 280
/** Threads on one document, resolved ones included. */
export const DOC_COMMENT_THREAD_LIMIT = 500
/** Comments in one thread, the first one included. */
export const DOC_COMMENT_REPLY_LIMIT = 100

export const DOC_COMMENT_STATUSES = ['open', 'resolved'] as const
export const docCommentStatusSchema = z.enum(DOC_COMMENT_STATUSES)
export type DocCommentStatus = z.infer<typeof docCommentStatusSchema>

/** Null once the person is no longer in the organization. */
const commentAuthorSchema = z.object({ id: actorIdSchema, name: z.string(), image: z.string().nullable() }).nullable()

export const docCommentSchema = z.object({
  id: idSchema,
  author: commentAuthorSchema,
  /** Whether the person asking wrote it. */
  mine: z.boolean(),
  body: z.string(),
  createdAt: isoDateSchema
})
export type DocComment = z.infer<typeof docCommentSchema>

export const docCommentThreadSchema = z.object({
  id: idSchema,
  quote: z.string(),
  status: docCommentStatusSchema,
  /** True while the document holds no text marked with this thread: the text was deleted. */
  detached: z.boolean(),
  /** What the person asking may do with the thread. */
  canResolve: z.boolean(),
  canDelete: z.boolean(),
  comments: z.array(docCommentSchema),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema
})
export type DocCommentThread = z.infer<typeof docCommentThreadSchema>

export const listDocCommentThreadsResSchema = z.object({ items: z.array(docCommentThreadSchema) })
export type ListDocCommentThreadsRes = z.infer<typeof listDocCommentThreadsResSchema>

const commentBodySchema = z.string().trim().min(1).max(DOC_COMMENT_BODY_MAX_LENGTH)

/** The client picks the id, because the same id goes into the mark it puts on the text. */
export const createDocCommentThreadReqSchema = z.strictObject({
  id: idSchema,
  quote: z.string().trim().min(1).max(DOC_COMMENT_QUOTE_MAX_LENGTH),
  body: commentBodySchema
})
export type CreateDocCommentThreadReq = z.infer<typeof createDocCommentThreadReqSchema>

export const createDocCommentReqSchema = z.strictObject({ body: commentBodySchema })
export type CreateDocCommentReq = z.infer<typeof createDocCommentReqSchema>

export const updateDocCommentThreadReqSchema = z.strictObject({ status: docCommentStatusSchema })
export type UpdateDocCommentThreadReq = z.infer<typeof updateDocCommentThreadReqSchema>

export const docCommentThreadParamsSchema = entityParamsSchema.extend({ threadId: idSchema })
export type DocCommentThreadParams = z.infer<typeof docCommentThreadParamsSchema>

/**
 * A nudge sent over the collaboration connection after comments changed, so everyone in the
 * document reads them again. It carries nothing: the comments themselves come from the API.
 */
export const DOC_COMMENTS_CHANGED = 'comments.changed'
export const docCommentsChangedSchema = z.strictObject({ type: z.literal(DOC_COMMENTS_CHANGED) })
