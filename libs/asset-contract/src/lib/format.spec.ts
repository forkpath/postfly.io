import { describe, expect, it } from 'vitest'

import { assetMeta, formatBytes, formatDuration } from './format'

describe('product formatting', () => {
  it('formats byte sizes with one decimal below 100 units', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(312 * 1024 * 1024)).toBe('312 MB')
  })

  it('formats durations as clock time', () => {
    expect(formatDuration(48_000)).toBe('00:48')
    expect(formatDuration(134_400)).toBe('02:14')
    expect(formatDuration(3_909_000)).toBe('1:05:09')
  })

  it('picks the most useful detail per asset type', () => {
    const base = { width: null, height: null, durationMs: null, sizeBytes: 2048 }
    expect(assetMeta({ ...base, type: 'image', width: 4032, height: 3024 })).toBe('4032×3024')
    expect(assetMeta({ ...base, type: 'audio', durationMs: 1_120_000 })).toBe('18:40')
    expect(assetMeta({ ...base, type: 'doc' })).toBe('2.0 KB')
  })
})
