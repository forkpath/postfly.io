// @vitest-environment node
import type { VideoSiteRule } from '@libs/asset-contract'
import type { VideoSitesCache } from '~/lib/capture/video-sites'

import { describe, expect, it, vi } from 'vitest'

import { DEFAULT_VIDEO_SITE_RULES } from '@libs/asset-contract'

import { createVideoSites, siteOrigins, VIDEO_SITES_FRESH_MS, VIDEO_SITES_MAX_AGE_MS } from '~/lib/capture/video-sites'
import { createVideoWatch } from '~/lib/capture/video-watch'

const YOUTUBE = DEFAULT_VIDEO_SITE_RULES.filter(rule => rule.site === 'youtube')

function sitesHarness(initial: VideoSitesCache | null = null) {
  const state = { cache: initial, clock: 1_800_000_000_000, answer: YOUTUBE as readonly VideoSiteRule[] | Error }
  const fetch = vi.fn(async () => {
    if (state.answer instanceof Error) throw state.answer
    return state.answer
  })
  const sites = createVideoSites({
    read: async () => state.cache,
    write: async cache => void (state.cache = cache),
    fetch,
    now: () => state.clock
  })
  return { state, fetch, sites }
}

describe('@m1.3 C-1.4 the sites the server says videos can be saved from', () => {
  it('asks the server once, then uses its answer for a while', async () => {
    const h = sitesHarness()
    await expect(h.sites.list()).resolves.toEqual(YOUTUBE)
    expect(h.state.cache).toEqual({ sites: YOUTUBE, fetchedAt: h.state.clock })
    h.state.clock += VIDEO_SITES_FRESH_MS - 1
    await h.sites.list()
    expect(h.fetch).toHaveBeenCalledTimes(1)
  })

  it('@m1.3 A8 picks up changed rules, and a site switched off, once the answer is no longer fresh', async () => {
    const h = sitesHarness()
    await h.sites.list()
    const moved: VideoSiteRule[] = [{ site: 'youtube', hosts: ['www.youtube.com'], pages: ['^/clip/'], player: null }]
    h.state.answer = moved
    h.state.clock += VIDEO_SITES_FRESH_MS
    await expect(h.sites.list()).resolves.toEqual(moved)
    h.state.answer = []
    h.state.clock += VIDEO_SITES_FRESH_MS
    await expect(h.sites.list()).resolves.toEqual([])
    expect(h.state.cache?.sites).toEqual([])
  })

  it('asks once for several pages loading at the same moment', async () => {
    const h = sitesHarness()
    await Promise.all([h.sites.list(), h.sites.list(), h.sites.list()])
    expect(h.fetch).toHaveBeenCalledTimes(1)
  })

  it('goes on with the last answer while the server is away, but not for more than a day', async () => {
    const h = sitesHarness()
    await h.sites.list()
    h.state.answer = new Error('offline')
    h.state.clock += VIDEO_SITES_FRESH_MS
    await expect(h.sites.list()).resolves.toEqual(YOUTUBE)
    h.state.clock += VIDEO_SITES_MAX_AGE_MS
    await expect(h.sites.list()).resolves.toEqual([])
    // Never having heard from the server means no site.
    const fresh = sitesHarness()
    fresh.state.answer = new Error('offline')
    await expect(fresh.sites.list()).resolves.toEqual([])
  })

  it('drops stored rules this version cannot use, and a stored value that is not a cache at all', async () => {
    const stored = {
      sites: [
        ...YOUTUBE,
        { site: 'vimeo', hosts: ['vimeo.com'], pages: ['^/'], player: null },
        { site: 'x', pages: ['('] }
      ],
      fetchedAt: 1_800_000_000_000
    } as unknown as VideoSitesCache
    await expect(sitesHarness(stored).sites.list()).resolves.toEqual(YOUTUBE)

    const junk = sitesHarness({ sites: 'yes' } as unknown as VideoSitesCache)
    await expect(junk.sites.list()).resolves.toEqual(YOUTUBE)
    expect(junk.fetch).toHaveBeenCalledTimes(1)
    // A clock set back does not make an answer fresh forever.
    const future = sitesHarness({ sites: [], fetchedAt: 1_900_000_000_000 })
    await expect(future.sites.list()).resolves.toEqual(YOUTUBE)
  })

  it('names the browser permission a site needs', () => {
    expect(siteOrigins({ hosts: ['x.com', 'twitter.com'] })).toEqual(['*://x.com/*', '*://twitter.com/*'])
  })
})

describe('@m1.3 C-1.4 where the banner is shown', () => {
  function watchHarness(rules: readonly VideoSiteRule[]) {
    const show = vi.fn(async () => undefined)
    const hide = vi.fn(async () => undefined)
    const sites = vi.fn(async () => rules)
    return { show, hide, sites, watch: createVideoWatch({ sites, show, hide }) }
  }

  it('@m1.3 A7 shows nothing anywhere while every site is switched off', async () => {
    const h = watchHarness([])
    await expect(h.watch.look(1, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')).resolves.toBe('ignored')
    expect(h.show).not.toHaveBeenCalled()
    expect(h.hide).not.toHaveBeenCalled()
  })

  it("shows the banner on a video page of a site that is on, with that site's rule", async () => {
    const h = watchHarness(YOUTUBE)
    await expect(h.watch.look(4, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')).resolves.toBe('shown')
    expect(h.show).toHaveBeenCalledWith(4, YOUTUBE[0])
  })

  it('takes it away on another page of the site, and leaves every other site alone', async () => {
    const h = watchHarness(YOUTUBE)
    await expect(h.watch.look(4, 'https://www.youtube.com/feed/subscriptions')).resolves.toBe('hidden')
    expect(h.hide).toHaveBeenCalledWith(4)
    for (const address of [
      'https://www.bilibili.com/video/BV1xx411c7mD',
      'https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
      'https://example.com/',
      'chrome://extensions',
      undefined
    ]) {
      await expect(h.watch.look(4, address), String(address)).resolves.toBe('ignored')
    }
    expect(h.show).not.toHaveBeenCalled()
    expect(h.hide).toHaveBeenCalledTimes(1)
  })

  it('does not ask the server about tabs whose address the browser keeps back', async () => {
    const h = watchHarness(YOUTUBE)
    await h.watch.look(4, undefined)
    expect(h.sites).not.toHaveBeenCalled()
  })

  it('@m1.3 A8 follows a changed rule with no change to the extension', async () => {
    const moved: VideoSiteRule[] = [{ site: 'youtube', hosts: ['www.youtube.com'], pages: ['^/clip/'], player: null }]
    const h = watchHarness(moved)
    await expect(h.watch.look(4, 'https://www.youtube.com/clip/Ugkx-new')).resolves.toBe('shown')
    await expect(h.watch.look(4, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')).resolves.toBe('hidden')
  })

  it('stays quiet when the page is out of reach', async () => {
    const h = watchHarness(YOUTUBE)
    h.show.mockRejectedValueOnce(new Error('Cannot access contents of the page'))
    await expect(h.watch.look(4, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')).resolves.toBe('ignored')
  })
})
