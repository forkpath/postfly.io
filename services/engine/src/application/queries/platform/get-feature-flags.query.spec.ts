import type { FeatureFlagStore } from '~/domain/ports/feature-flag.port'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { defaultFeatureFlags } from '@libs/platform-contract'

import { FEATURE_FLAG_CACHE_MS, GetFeatureFlagsHandler } from './get-feature-flags.query'

describe('GetFeatureFlagsHandler', () => {
  afterEach(() => vi.useRealTimers())

  it('returns registry defaults when nothing is overridden', async () => {
    const store: FeatureFlagStore = { listOverrides: vi.fn().mockResolvedValue([]) }

    await expect(new GetFeatureFlagsHandler(store).execute()).resolves.toEqual(defaultFeatureFlags())
  })

  it('applies overrides, hides unregistered flags and re-reads after the cache window', async () => {
    vi.useFakeTimers()
    const listOverrides = vi
      .fn()
      .mockResolvedValueOnce([
        { key: 'extension.video-capture', enabled: true },
        { key: 'retired.flag', enabled: true }
      ])
      .mockResolvedValueOnce([])
    const handler = new GetFeatureFlagsHandler({ listOverrides })

    const first = await handler.execute()
    expect(first).toEqual({ ...defaultFeatureFlags(), 'extension.video-capture': true })

    await handler.execute()
    expect(listOverrides).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(FEATURE_FLAG_CACHE_MS + 1)
    await expect(handler.execute()).resolves.toEqual(defaultFeatureFlags())
    expect(listOverrides).toHaveBeenCalledTimes(2)
  })

  it('does not cache a failed read', async () => {
    const listOverrides = vi.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce([])
    const handler = new GetFeatureFlagsHandler({ listOverrides })

    await expect(handler.execute()).rejects.toThrow('db down')
    await expect(handler.execute()).resolves.toEqual(defaultFeatureFlags())
  })
})
