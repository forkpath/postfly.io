import { defaultFeatureFlags, isFeatureFlagKey, parseFeatureFlags, resolveFeatureFlags } from './feature-flags'

describe('feature flags', () => {
  it('ships video capture in the extension switched off, for all sites and for each one', () => {
    const flags = defaultFeatureFlags()
    expect(flags['extension.video-capture']).toBe(false)
    for (const site of ['youtube', 'bilibili', 'xiaohongshu', 'x'] as const) {
      expect(flags[`extension.video-capture.${site}`], site).toBe(false)
    }
  })

  it('applies stored overrides and ignores flags that are not registered', () => {
    const flags = resolveFeatureFlags([
      { key: 'extension.video-capture', enabled: true },
      { key: 'retired.flag', enabled: true }
    ])

    expect(flags).toEqual({ ...defaultFeatureFlags(), 'extension.video-capture': true })
    expect(isFeatureFlagKey('retired.flag')).toBe(false)
    expect(isFeatureFlagKey('toString')).toBe(false)
  })

  it('falls back to defaults for malformed responses', () => {
    expect(parseFeatureFlags(null)).toEqual(defaultFeatureFlags())
    expect(parseFeatureFlags({ flags: 'yes' })).toEqual(defaultFeatureFlags())
    expect(parseFeatureFlags({ flags: { 'extension.video-capture': 'true' } })).toEqual(defaultFeatureFlags())
    expect(parseFeatureFlags({ flags: { 'extension.video-capture': true, other: true } })).toEqual({
      ...defaultFeatureFlags(),
      'extension.video-capture': true
    })
  })
})
