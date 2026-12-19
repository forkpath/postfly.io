import type { VideoSiteRule } from '@libs/asset-contract'

import { videoSiteRuleSchema } from '@libs/asset-contract'

/** The sites the server last said videos can be saved from, and when it said so. */
export interface VideoSitesCache {
  readonly sites: readonly VideoSiteRule[]
  /** Epoch milliseconds. */
  readonly fetchedAt: number
}

/** How long an answer is used before the server is asked again. */
export const VIDEO_SITES_FRESH_MS = 5 * 60 * 1000
/** Past this an answer the server can no longer confirm is not used: a site may have been switched off. */
export const VIDEO_SITES_MAX_AGE_MS = 24 * 60 * 60 * 1000

export interface VideoSitesDeps {
  readonly read: () => Promise<VideoSitesCache | null>
  readonly write: (cache: VideoSitesCache) => Promise<void>
  /** Asks the server. Rejects when it cannot be reached. */
  readonly fetch: () => Promise<readonly VideoSiteRule[]>
  readonly now: () => number
}

/** What was stored may be from an older version of the extension: keep only rules this one can use. */
function usable(cache: VideoSitesCache | null): VideoSitesCache | null {
  if (!cache || typeof cache.fetchedAt !== 'number' || !Array.isArray(cache.sites)) return null
  return {
    fetchedAt: cache.fetchedAt,
    sites: cache.sites.flatMap(candidate => {
      const rule = videoSiteRuleSchema.safeParse(candidate)
      return rule.success ? [rule.data] : []
    })
  }
}

/**
 * The sites videos can be saved from, by the server's word. The rules come from the server so a
 * site's new page layout needs no new release of the extension. With every switch off, which is
 * how the product ships, the list is empty and no banner is ever shown.
 */
export function createVideoSites(deps: VideoSitesDeps) {
  let asking: Promise<readonly VideoSiteRule[]> | null = null

  async function refresh(stale: VideoSitesCache | null): Promise<readonly VideoSiteRule[]> {
    try {
      const sites = await deps.fetch()
      await deps.write({ sites, fetchedAt: deps.now() })
      return sites
    } catch {
      // The server is away: go on with what it said last, unless that is too old to trust.
      return stale && deps.now() - stale.fetchedAt <= VIDEO_SITES_MAX_AGE_MS ? stale.sites : []
    }
  }

  return {
    async list(): Promise<readonly VideoSiteRule[]> {
      const cached = usable(await deps.read())
      const age = cached ? deps.now() - cached.fetchedAt : Infinity
      if (cached && age >= 0 && age < VIDEO_SITES_FRESH_MS) return cached.sites
      asking ??= refresh(cached).finally(() => {
        asking = null
      })
      return asking
    }
  }
}

/** The match patterns that cover a rule's hosts, for asking the browser's permission. */
export const siteOrigins = (rule: Pick<VideoSiteRule, 'hosts'>): string[] => rule.hosts.map(host => `*://${host}/*`)
