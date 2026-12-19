import type { VideoSiteRule } from '@libs/asset-contract'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_VIDEO_SITE_RULES } from '@libs/asset-contract'

import { EnabledVideoSites, GetVideoSitesHandler, VIDEO_SITE_CACHE_MS } from './get-video-sites.query'

const on = (...keys: string[]) => keys.map(key => ({ key, enabled: true }))
const ALL = 'extension.video-capture'

function harness(overrides: { key: string; enabled: boolean }[], stored: VideoSiteRule[] = []) {
  const flags = { listOverrides: vi.fn(async () => overrides) }
  const sites = { listRules: vi.fn(async () => stored) }
  return { flags, sites, enabled: new EnabledVideoSites(flags, sites) }
}

describe('@m1.3 C-1.4 the sites videos can be saved from', () => {
  afterEach(() => vi.useRealTimers())

  it('@m1.3 A7 is empty as shipped, and the rule table is not even read', async () => {
    const h = harness([])
    await expect(new GetVideoSitesHandler(h.enabled).execute()).resolves.toEqual([])
    expect(h.sites.listRules).not.toHaveBeenCalled()
  })

  it("needs both the switch for all sites and the site's own switch", async () => {
    await expect(harness(on(ALL)).enabled.rules()).resolves.toEqual([])
    await expect(harness(on(`${ALL}.youtube`)).enabled.rules()).resolves.toEqual([])
    await expect(harness(on(ALL, `${ALL}.bilibili`)).enabled.rules()).resolves.toEqual(
      DEFAULT_VIDEO_SITE_RULES.filter(rule => rule.site === 'bilibili')
    )
  })

  it('@m1.3 A8 a stored rule replaces the built-in one for its site only', async () => {
    const stored: VideoSiteRule = { site: 'x', hosts: ['x.com'], pages: ['^/i/videos/\\d+'], player: null }
    const rules = await harness(on(ALL, `${ALL}.x`, `${ALL}.youtube`), [stored]).enabled.rules()
    expect(rules).toEqual([DEFAULT_VIDEO_SITE_RULES.find(rule => rule.site === 'youtube'), stored])
  })

  it('reads again after the cache window, and does not cache a failed read', async () => {
    vi.useFakeTimers()
    const h = harness(on(ALL, `${ALL}.x`))
    await h.enabled.rules()
    await h.enabled.rules()
    expect(h.flags.listOverrides).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(VIDEO_SITE_CACHE_MS + 1)
    h.flags.listOverrides.mockRejectedValueOnce(new Error('db down'))
    await expect(h.enabled.rules()).rejects.toThrow('db down')
    await expect(h.enabled.rules()).resolves.toHaveLength(1)
    expect(h.flags.listOverrides).toHaveBeenCalledTimes(3)
  })
})
