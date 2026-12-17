import type { AssetSearchClient, AssetSearchDocument } from './asset-search-index'

import { describe, expect, it, vi } from 'vitest'

import { AssetSearchIndex, assetSearchIndexFromEnvironment, assetSearchIndexName } from './asset-search-index'

const failure = (statusCode: number) => Object.assign(new Error(`status ${statusCode}`), { meta: { statusCode } })

function harness() {
  const client = {
    search: vi.fn(async (): Promise<unknown> => ({ hits: { hits: [] } })),
    bulk: vi.fn(async (): Promise<unknown> => ({ errors: false, items: [] })),
    deleteByQuery: vi.fn(async (): Promise<unknown> => ({ deleted: 2 })),
    close: vi.fn(async () => undefined),
    indices: { create: vi.fn(async (): Promise<unknown> => ({})), refresh: vi.fn(async (): Promise<unknown> => ({})) }
  }
  return { client, index: new AssetSearchIndex(client as unknown as AssetSearchClient, 'test-assets-v1') }
}

const now = new Date('2026-12-18T00:00:00.000Z')
const document: AssetSearchDocument = {
  id: 'asset-1',
  organizationId: 'org-1',
  title: 'City',
  text: ['City', 'city.png'],
  updatedAt: now,
  syncedAt: now
}

describe('AssetSearchIndex', () => {
  it('names the index after the environment prefix and the mapping version', () => {
    expect(assetSearchIndexName('postfly-staging')).toBe('postfly-staging-assets-v1')
  })

  it('creates the index with a strict mapping and tolerates it existing already', async () => {
    const h = harness()
    await h.index.ensure()
    expect(h.client.indices.create).toHaveBeenCalledWith(
      expect.objectContaining({
        index: 'test-assets-v1',
        mappings: expect.objectContaining({ dynamic: 'strict' })
      })
    )
    h.client.indices.create.mockRejectedValueOnce(failure(400))
    await expect(h.index.ensure()).resolves.toBeUndefined()
    h.client.indices.create.mockRejectedValueOnce(failure(503))
    await expect(h.index.ensure()).rejects.toThrow('status 503')
    h.client.indices.create.mockRejectedValueOnce(null)
    await expect(h.index.ensure()).rejects.toBeNull()
  })

  it('writes documents under the asset id and sends nothing for an empty batch', async () => {
    const h = harness()
    await h.index.upsert([])
    expect(h.client.bulk).not.toHaveBeenCalled()
    await h.index.upsert([document])
    const { id, ...body } = document
    expect(h.client.bulk).toHaveBeenCalledWith({
      operations: [{ index: { _index: 'test-assets-v1', _id: id } }, body]
    })
  })

  it('fails the batch when Elasticsearch rejects a document', async () => {
    const h = harness()
    h.client.bulk.mockResolvedValueOnce({
      errors: true,
      items: [{ index: { status: 201 } }, { index: { status: 400, error: { reason: 'strict mapping' } } }]
    })
    await expect(h.index.upsert([document])).rejects.toThrow('Search index rejected a document: strict mapping')
    h.client.bulk.mockResolvedValueOnce({ errors: true, items: [] })
    await expect(h.index.upsert([document])).rejects.toThrow('unknown reason')
  })

  it('reports the newest change it holds, or null when it is empty or missing', async () => {
    const h = harness()
    h.client.search.mockResolvedValueOnce({ hits: { hits: [] }, aggregations: { newest: { value: now.getTime() } } })
    expect(await h.index.newestUpdatedAt()).toEqual(now)
    h.client.search.mockResolvedValueOnce({ hits: { hits: [] }, aggregations: { newest: { value: null } } })
    expect(await h.index.newestUpdatedAt()).toBeNull()
    expect(await h.index.newestUpdatedAt()).toBeNull()
    h.client.search.mockRejectedValueOnce(failure(404))
    expect(await h.index.newestUpdatedAt()).toBeNull()
    h.client.search.mockRejectedValueOnce(failure(500))
    await expect(h.index.newestUpdatedAt()).rejects.toThrow('status 500')
  })

  it('removes documents not written since a given time', async () => {
    const h = harness()
    expect(await h.index.removeNotSyncedSince(now)).toBe(2)
    expect(h.client.deleteByQuery).toHaveBeenCalledWith({
      index: 'test-assets-v1',
      conflicts: 'proceed',
      query: { range: { syncedAt: { lt: now.toISOString() } } }
    })
    h.client.deleteByQuery.mockResolvedValueOnce({})
    expect(await h.index.removeNotSyncedSince(now)).toBe(0)
  })

  it('searches inside one organization and requires every word, each as a prefix', async () => {
    const h = harness()
    h.client.search.mockResolvedValueOnce({ hits: { hits: [{ _id: 'b' }, { _id: 'a' }, {}] } })
    expect(await h.index.matchingIds('org-1', '  sky   nig ')).toEqual(['b', 'a'])
    expect(h.client.search).toHaveBeenCalledWith({
      index: 'test-assets-v1',
      size: 1000,
      _source: false,
      timeout: '2000ms',
      query: {
        bool: {
          filter: [{ term: { organizationId: 'org-1' } }],
          must: [
            { match_bool_prefix: { text: { query: 'sky', operator: 'and' } } },
            { match_bool_prefix: { text: { query: 'nig', operator: 'and' } } }
          ],
          should: [
            { match_bool_prefix: { title: { query: 'sky', boost: 2 } } },
            { match_bool_prefix: { title: { query: 'nig', boost: 2 } } }
          ]
        }
      }
    })
  })

  it('answers a blank query without asking, and reads at most eight words', async () => {
    const h = harness()
    expect(await h.index.matchingIds('org-1', '   ')).toEqual([])
    expect(h.client.search).not.toHaveBeenCalled()
    await h.index.matchingIds('org-1', 'a b c d e f g h i j', 5)
    const request = h.client.search.mock.calls[0] as unknown as [{ size: number; query: { bool: { must: unknown[] } } }]
    expect(request[0].size).toBe(5)
    expect(request[0].query.bool.must).toHaveLength(8)
  })

  it('refreshes and closes through the client', async () => {
    const h = harness()
    await h.index.refresh()
    expect(h.client.indices.refresh).toHaveBeenCalledWith({ index: 'test-assets-v1' })
    await h.index.close()
    expect(h.client.close).toHaveBeenCalledOnce()
  })

  it('exists only when an Elasticsearch host is configured', async () => {
    expect(assetSearchIndexFromEnvironment({})).toBeNull()
    expect(assetSearchIndexFromEnvironment({ ELASTICSEARCH_HOST: '' })).toBeNull()
    const plain = assetSearchIndexFromEnvironment({ ELASTICSEARCH_HOST: 'localhost' })
    expect(plain?.name).toBe('postfly-assets-v1')
    await plain?.close()
    const configured = assetSearchIndexFromEnvironment({
      ELASTICSEARCH_HOST: 'search',
      ELASTICSEARCH_PORT: '9201',
      ELASTICSEARCH_API_KEY: 'key',
      ELASTICSEARCH_DATA_INDEX: 'postfly-staging',
      ELASTICSEARCH_MAX_RETRIES: 'many',
      ELASTICSEARCH_REQUEST_TIMEOUT: '1500'
    })
    expect(configured?.name).toBe('postfly-staging-assets-v1')
    await configured?.close()
  })
})
