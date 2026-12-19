import type { VideoSiteRule } from '@libs/asset-contract'

import { matchVideoSite } from '@libs/asset-contract'

export interface VideoWatchDeps {
  /** The sites videos can be saved from right now. */
  readonly sites: () => Promise<readonly VideoSiteRule[]>
  /** Puts the banner on the tab's page. Rejects when the page is out of the extension's reach. */
  readonly show: (tabId: number, rule: VideoSiteRule) => Promise<void>
  readonly hide: (tabId: number) => Promise<void>
}

/**
 * Decides, each time a tab shows a new address, whether the banner belongs there: on a video page
 * of a site that is switched on it is shown, on any other page of such a site it is taken away
 * (these sites move between pages without reloading), and everywhere else nothing is touched.
 * The browser only tells the address of tabs on sites the person allowed, so `address` is
 * missing for all the others.
 */
export function createVideoWatch(deps: VideoWatchDeps) {
  return {
    async look(tabId: number, address: string | undefined): Promise<'shown' | 'hidden' | 'ignored'> {
      if (!address || !/^https?:\/\//i.test(address)) return 'ignored'
      const rules = await deps.sites()
      if (rules.length === 0) return 'ignored'
      const rule = matchVideoSite(rules, address)
      try {
        if (rule) {
          await deps.show(tabId, rule)
          return 'shown'
        }
        const host = new URL(address).hostname.toLowerCase()
        if (!rules.some(candidate => candidate.hosts.includes(host))) return 'ignored'
        await deps.hide(tabId)
        return 'hidden'
      } catch {
        // The tab closed, or the page is one the extension may not touch.
        return 'ignored'
      }
    }
  }
}
