import type { estypes } from '@elastic/elasticsearch'

import { Client } from '@elastic/elasticsearch'

/** What the search index holds for one asset. The id is the document id. */
export interface AssetSearchDocument {
  id: string
  organizationId: string
  title: string
  /** Everything a search should match: title, file names, project name and tag names. */
  text: string[]
  updatedAt: Date
  /** When the indexer wrote the document; a full pass removes documents it did not touch. */
  syncedAt: Date
}

/** The part of the Elasticsearch client the index uses; tests pass a fake. */
export interface AssetSearchClient {
  search(request: estypes.SearchRequest): Promise<estypes.SearchResponse>
  bulk(request: estypes.BulkRequest): Promise<estypes.BulkResponse>
  deleteByQuery(request: estypes.DeleteByQueryRequest): Promise<estypes.DeleteByQueryResponse>
  close(): Promise<void>
  indices: {
    create(request: estypes.IndicesCreateRequest): Promise<unknown>
    refresh(request: estypes.IndicesRefreshRequest): Promise<unknown>
  }
}

export const ASSET_SEARCH_INDEX = Symbol('AssetSearchIndex')

/** A change to the mapping needs a new version: the indexer fills an empty index from scratch. */
const INDEX_VERSION = 1
/** Words of a query beyond this many are ignored. */
const MAX_QUERY_WORDS = 8
/** A search hands back at most this many ids; the database applies the other filters. */
export const ASSET_SEARCH_MAX_IDS = 1000
const SEARCH_TIMEOUT_MS = 2000

/**
 * One analyzer for every language we expect. File-name separators become spaces, Latin text is
 * lower-cased and folded to ASCII, CJK text is indexed as single characters and as pairs, so
 * a single character finds something and longer words must appear side by side.
 */
const INDEX_BODY = {
  settings: {
    number_of_shards: 1,
    number_of_replicas: 0,
    analysis: {
      char_filter: {
        separators: { type: 'pattern_replace' as const, pattern: '[_\\-.]+', replacement: ' ' }
      },
      filter: {
        cjk_pairs_and_singles: { type: 'cjk_bigram' as const, output_unigrams: true }
      },
      analyzer: {
        postfly_text: {
          type: 'custom' as const,
          char_filter: ['separators'],
          tokenizer: 'standard',
          filter: ['cjk_width', 'lowercase', 'asciifolding', 'cjk_pairs_and_singles']
        },
        // Queries ask for pairs only (a lone character stays single), so "塔东" does not match "东京塔".
        postfly_query: {
          type: 'custom' as const,
          char_filter: ['separators'],
          tokenizer: 'standard',
          filter: ['cjk_width', 'lowercase', 'asciifolding', 'cjk_bigram']
        }
      }
    }
  },
  mappings: {
    dynamic: 'strict' as const,
    properties: {
      organizationId: { type: 'keyword' as const },
      title: { type: 'text' as const, analyzer: 'postfly_text', search_analyzer: 'postfly_query' },
      text: { type: 'text' as const, analyzer: 'postfly_text', search_analyzer: 'postfly_query' },
      updatedAt: { type: 'date' as const },
      syncedAt: { type: 'date' as const }
    }
  }
}

export function assetSearchIndexName(prefix: string): string {
  return `${prefix}-assets-v${INDEX_VERSION}`
}

function statusOf(error: unknown): number | undefined {
  const status = (error as { meta?: { statusCode?: unknown } } | null)?.meta?.statusCode
  return typeof status === 'number' ? status : undefined
}

/**
 * The asset search index. Elasticsearch never decides what a user may see: it only suggests ids
 * inside one organization, and the caller reads the assets from the database afterwards.
 */
export class AssetSearchIndex {
  constructor(
    private readonly client: AssetSearchClient,
    readonly name: string
  ) {}

  /** Creates the index when it is missing; safe to call from several processes at once. */
  async ensure(): Promise<void> {
    try {
      await this.client.indices.create({ index: this.name, ...INDEX_BODY })
    } catch (error) {
      if (statusOf(error) !== 400) throw error
    }
  }

  /** Writes documents by id, so writing the same asset twice leaves one document. */
  async upsert(documents: AssetSearchDocument[]): Promise<void> {
    if (documents.length === 0) return
    const result = await this.client.bulk({
      operations: documents.flatMap(({ id, ...body }) => [{ index: { _index: this.name, _id: id } }, body])
    })
    if (result.errors) {
      const failed = result.items.find(item => item.index?.error)?.index?.error
      throw new Error(`Search index rejected a document: ${failed?.reason ?? 'unknown reason'}`)
    }
  }

  /** Makes what was just written visible to searches; only tests need to wait for that. */
  async refresh(): Promise<void> {
    await this.client.indices.refresh({ index: this.name })
  }

  /** The newest asset change the index knows about, or null when it is empty or missing. */
  async newestUpdatedAt(): Promise<Date | null> {
    try {
      const result = await this.client.search({
        index: this.name,
        size: 0,
        aggs: { newest: { max: { field: 'updatedAt' } } }
      })
      const newest = (result.aggregations?.['newest'] as { value: number | null } | undefined)?.value
      return typeof newest === 'number' ? new Date(newest) : null
    } catch (error) {
      if (statusOf(error) === 404) return null
      throw error
    }
  }

  /** Drops documents the indexer has not written since `before`: their assets are gone. */
  async removeNotSyncedSince(before: Date): Promise<number> {
    const result = await this.client.deleteByQuery({
      index: this.name,
      conflicts: 'proceed',
      query: { range: { syncedAt: { lt: before.toISOString() } } }
    })
    return result.deleted ?? 0
  }

  /**
   * Ids of the organization's assets that match every word of `q`, best first; each word may be
   * the beginning of a longer one. Throws when Elasticsearch cannot answer: the caller decides
   * the fallback.
   */
  async matchingIds(organizationId: string, q: string, limit = ASSET_SEARCH_MAX_IDS): Promise<string[]> {
    const words = q.trim().split(/\s+/).filter(Boolean).slice(0, MAX_QUERY_WORDS)
    if (words.length === 0) return []
    const result = await this.client.search({
      index: this.name,
      size: limit,
      _source: false,
      timeout: `${SEARCH_TIMEOUT_MS}ms`,
      query: {
        bool: {
          filter: [{ term: { organizationId } }],
          must: words.map(word => ({ match_bool_prefix: { text: { query: word, operator: 'and' as const } } })),
          should: words.map(word => ({ match_bool_prefix: { title: { query: word, boost: 2 } } }))
        }
      }
    })
    return result.hits.hits.flatMap(hit => (hit._id ? [hit._id] : []))
  }

  async close(): Promise<void> {
    await this.client.close()
  }
}

type Environment = Record<string, string | undefined>

const whole = (value: string | undefined, fallback: number) => {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

/**
 * The index for this environment, or null when no Elasticsearch host is configured: search then
 * falls back to matching titles in the database and nothing is indexed.
 */
export function assetSearchIndexFromEnvironment(environment: Environment): AssetSearchIndex | null {
  const host = environment['ELASTICSEARCH_HOST']
  if (!host) return null
  const apiKey = environment['ELASTICSEARCH_API_KEY']
  const client = new Client({
    node: `http://${host}:${whole(environment['ELASTICSEARCH_PORT'], 9200)}`,
    ...(apiKey ? { auth: { apiKey } } : {}),
    maxRetries: whole(environment['ELASTICSEARCH_MAX_RETRIES'], 3),
    requestTimeout: whole(environment['ELASTICSEARCH_REQUEST_TIMEOUT'], 30000)
  })
  return new AssetSearchIndex(client, assetSearchIndexName(environment['ELASTICSEARCH_DATA_INDEX'] || 'postfly'))
}
