import type { AssetSearchIndex } from '@libs/server-elasticsearch'

import { Logger } from '@nestjs/common'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { ElasticsearchAssetSearch } from './elasticsearch-asset-search'

function fakeIndex() {
  return { matchingIds: vi.fn(async (): Promise<string[]> => ['a', 'b']), close: vi.fn(async () => undefined) }
}

describe('ElasticsearchAssetSearch', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('answers null when no search host is configured', async () => {
    const search = new ElasticsearchAssetSearch(null)
    expect(await search.matchingIds('org-1', 'city')).toBeNull()
    await expect(search.onModuleDestroy()).resolves.toBeUndefined()
  })

  it('hands back the ids the index matched and closes the client on shutdown', async () => {
    const index = fakeIndex()
    const search = new ElasticsearchAssetSearch(index as unknown as AssetSearchIndex)
    expect(await search.matchingIds('org-1', 'city')).toEqual(['a', 'b'])
    expect(index.matchingIds).toHaveBeenCalledWith('org-1', 'city')
    await search.onModuleDestroy()
    expect(index.close).toHaveBeenCalledOnce()
  })

  it('answers null when the index fails, and warns at most once a minute', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-17T00:00:00Z') })
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    const index = fakeIndex()
    index.matchingIds.mockRejectedValueOnce(new Error('connect ECONNREFUSED')).mockRejectedValue('timeout')
    const search = new ElasticsearchAssetSearch(index as unknown as AssetSearchIndex)

    expect(await search.matchingIds('org-1', 'city')).toBeNull()
    expect(await search.matchingIds('org-1', 'city')).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenLastCalledWith('Search index did not answer: connect ECONNREFUSED')

    vi.advanceTimersByTime(60_000)
    expect(await search.matchingIds('org-1', 'city')).toBeNull()
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenLastCalledWith('Search index did not answer: timeout')
  })
})
