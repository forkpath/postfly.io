import { z } from 'zod'

import { ASSET_SOURCE_TITLE_MAX_LENGTH } from './asset'
import { INGEST_MAX_TAGS, INGEST_URL_MAX_LENGTH } from './ingest'
import { idSchema } from './shared'

/** The sites whose videos the browser extension can save, each behind its own switch. */
export const VIDEO_SITES = ['youtube', 'bilibili', 'xiaohongshu', 'x'] as const
export const videoSiteSchema = z.enum(VIDEO_SITES)
export type VideoSite = z.infer<typeof videoSiteSchema>

/** The switch that turns video saving off everywhere, whatever the sites' own switches say. */
export const VIDEO_CAPTURE_FLAG = 'extension.video-capture'
/** A site's own switch. Both it and `VIDEO_CAPTURE_FLAG` must be on. */
export const videoSiteFlag = <S extends VideoSite>(site: S) => `${VIDEO_CAPTURE_FLAG}.${site}` as const

/** The largest video the server downloads on a person's behalf. */
export const INGEST_VIDEO_MAX_BYTES = 2 * 1024 * 1024 * 1024

const RULE_MAX_ENTRIES = 20
const RULE_MAX_PATTERN_LENGTH = 300

/**
 * How a video page of one site is recognised. The server hands these to the extension, so a
 * site's new page layout is followed by changing a rule, not by releasing the extension.
 */
export const videoSiteRuleSchema = z.strictObject({
  site: videoSiteSchema,
  /** Exact host names of the site. */
  hosts: z
    .array(
      z
        .string()
        .max(253)
        .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/)
    )
    .min(1)
    .max(RULE_MAX_ENTRIES),
  /** Regular expressions tried against the address's path and query; one match is enough. */
  pages: z
    .array(
      z
        .string()
        .min(1)
        .max(RULE_MAX_PATTERN_LENGTH)
        .refine(source => compile(source) !== null, 'Not a regular expression')
    )
    .min(1)
    .max(RULE_MAX_ENTRIES),
  /** CSS selector of the player. When set, the page counts as a video page only once it is there. */
  player: z.string().min(1).max(RULE_MAX_PATTERN_LENGTH).nullable()
})
export type VideoSiteRule = z.infer<typeof videoSiteRuleSchema>

/** The rules a server starts with; a stored rule for a site replaces the one here. */
export const DEFAULT_VIDEO_SITE_RULES: readonly VideoSiteRule[] = [
  {
    site: 'youtube',
    hosts: ['www.youtube.com', 'm.youtube.com'],
    pages: ['^/watch\\?(.*&)?v=[\\w-]{6,}', '^/shorts/[\\w-]{6,}'],
    player: 'video'
  },
  {
    site: 'bilibili',
    hosts: ['www.bilibili.com'],
    pages: ['^/video/(BV[0-9A-Za-z]+|av\\d+)'],
    player: 'video'
  },
  {
    site: 'xiaohongshu',
    hosts: ['www.xiaohongshu.com'],
    pages: ['^/explore/[0-9a-f]+', '^/discovery/item/[0-9a-f]+'],
    player: 'video'
  },
  {
    site: 'x',
    hosts: ['x.com', 'twitter.com'],
    pages: ['^/[^/]+/status/\\d+'],
    player: 'video'
  }
]

/**
 * The sites people can save videos from right now, with the rule each is recognised by. A site
 * counts only while the switch for all sites and its own switch are both on.
 */
export function enabledVideoSites(
  flags: Readonly<Record<string, boolean | undefined>>,
  stored: readonly VideoSiteRule[]
): VideoSiteRule[] {
  if (flags[VIDEO_CAPTURE_FLAG] !== true) return []
  return VIDEO_SITES.filter(site => flags[videoSiteFlag(site)] === true).flatMap(site => {
    const rule =
      stored.find(candidate => candidate.site === site) ??
      DEFAULT_VIDEO_SITE_RULES.find(candidate => candidate.site === site)
    return rule ? [rule] : []
  })
}

function compile(source: string): RegExp | null {
  try {
    return new RegExp(source)
  } catch {
    return null
  }
}

/**
 * The rule whose site this address is a video page of, or null. Only the address is looked at:
 * whether the player is on the page is for the extension to check.
 */
export function matchVideoSite(rules: readonly VideoSiteRule[], address: string): VideoSiteRule | null {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase()
  const page = url.pathname + url.search
  for (const rule of rules) {
    if (!rule.hosts.includes(host)) continue
    if (rule.pages.some(source => compile(source)?.test(page))) return rule
  }
  return null
}

/** The sites that are switched on, with their rules. */
export const listVideoSitesResSchema = z.object({ sites: z.array(videoSiteRuleSchema) })
export type ListVideoSitesRes = z.infer<typeof listVideoSitesResSchema>

const videoPageUrlSchema = z
  .string()
  .max(INGEST_URL_MAX_LENGTH)
  .url()
  .refine(url => /^https?:\/\//i.test(url), 'Only http and https addresses can be fetched')

/**
 * Asks the server to download the video of a page on one of the supported sites. The client
 * chooses `id`: sending the same request again does not download twice.
 */
export const ingestVideoReqSchema = z.strictObject({
  id: idSchema,
  /** The address of the video's page. It becomes the asset's source. */
  url: videoPageUrlSchema,
  sourceTitle: z
    .string()
    .trim()
    .transform(title => title.slice(0, ASSET_SOURCE_TITLE_MAX_LENGTH))
    .optional(),
  projectId: idSchema.nullable().optional(),
  tagIds: z.array(idSchema).max(INGEST_MAX_TAGS).optional()
})
export type IngestVideoReq = z.input<typeof ingestVideoReqSchema>

export const ingestVideoResSchema = z.object({ jobId: idSchema })
export type IngestVideoRes = z.infer<typeof ingestVideoResSchema>

/** What the `ingest.video` job is given, kept on the job row. */
export const ingestVideoInputSchema = z.object({
  url: videoPageUrlSchema,
  site: videoSiteSchema,
  sourceTitle: z.string().nullable(),
  projectId: idSchema.nullable(),
  tagIds: z.array(idSchema)
})
export type IngestVideoInput = z.infer<typeof ingestVideoInputSchema>
