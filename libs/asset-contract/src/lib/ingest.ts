import { z } from 'zod'

import { ASSET_SOURCE_TITLE_MAX_LENGTH } from './asset'
import { idSchema } from './shared'

/** The largest image the server downloads on a person's behalf. */
export const INGEST_IMAGE_MAX_BYTES = 20 * 1024 * 1024
export const INGEST_URL_MAX_LENGTH = 2048
/** The same limit as an upload's tags. */
export const INGEST_MAX_TAGS = 50

const webUrlSchema = z
  .string()
  .max(INGEST_URL_MAX_LENGTH)
  .url()
  .refine(url => /^https?:\/\//i.test(url), 'Only http and https addresses can be fetched')

/**
 * Asks the server to download an image from the public web into the library, for images a
 * client cannot read itself (the browser extension on a site that does not allow cross-site
 * reads). The client chooses `id`: sending the same request again does not download twice.
 */
export const ingestImageReqSchema = z.strictObject({
  id: idSchema,
  url: webUrlSchema,
  /** The page the image was on. */
  sourceUrl: webUrlSchema.optional(),
  sourceTitle: z
    .string()
    .trim()
    .transform(title => title.slice(0, ASSET_SOURCE_TITLE_MAX_LENGTH))
    .optional(),
  /** Where the image is filed, as for an upload. */
  projectId: idSchema.nullable().optional(),
  tagIds: z.array(idSchema).max(INGEST_MAX_TAGS).optional()
})
export type IngestImageReq = z.input<typeof ingestImageReqSchema>

/** The download runs as a job; the asset appears when it succeeds. */
export const ingestImageResSchema = z.object({ jobId: idSchema })
export type IngestImageRes = z.infer<typeof ingestImageResSchema>

/** What the `ingest.image` job is given, kept on the job row. */
export const ingestImageInputSchema = z.object({
  url: webUrlSchema,
  sourceUrl: z.string().nullable(),
  sourceTitle: z.string().nullable(),
  /** Absent on jobs queued before filing was offered. */
  projectId: idSchema.nullable().default(null),
  tagIds: z.array(idSchema).default([])
})
export type IngestImageInput = z.infer<typeof ingestImageInputSchema>

/** The content types of a web page that `ingest.url` turns into a document. */
export const WEB_PAGE_MIMES: readonly string[] = ['text/html', 'application/xhtml+xml']

/**
 * Asks the server to collect what a link points to: a web page becomes a document (the article,
 * with its pictures), a link straight to an image becomes an image. This is what the phone sends
 * when a link is shared to Postfly. The client chooses `id`: sending the same request again does
 * not collect twice.
 */
export const ingestUrlReqSchema = z.strictObject({
  id: idSchema,
  url: webUrlSchema,
  /** The title the sharing app gave the link, when it gave one. */
  sourceTitle: z
    .string()
    .trim()
    .transform(title => title.slice(0, ASSET_SOURCE_TITLE_MAX_LENGTH))
    .optional(),
  projectId: idSchema.nullable().optional(),
  tagIds: z.array(idSchema).max(INGEST_MAX_TAGS).optional()
})
export type IngestUrlReq = z.input<typeof ingestUrlReqSchema>

export const ingestUrlResSchema = z.object({ jobId: idSchema })
export type IngestUrlRes = z.infer<typeof ingestUrlResSchema>

/** What the `ingest.url` job is given, kept on the job row. */
export const ingestUrlInputSchema = z.object({
  url: webUrlSchema,
  sourceTitle: z.string().nullable(),
  projectId: idSchema.nullable().default(null),
  tagIds: z.array(idSchema).default([])
})
export type IngestUrlInput = z.infer<typeof ingestUrlInputSchema>

/** What the browser extension uploads when a page or a selection is clipped: a snapshot of its HTML. */
export const WEB_CLIP_MIME = 'text/html'
/** The largest snapshot that is turned into a document. */
export const WEB_CLIP_MAX_BYTES = 5 * 1024 * 1024
/** How a snapshot says what it holds: `<meta name="postfly-clip" content="page|selection">`. */
export const WEB_CLIP_META_NAME = 'postfly-clip'
export type WebClipMode = 'page' | 'selection'
