import type { AssetSearchIndex } from '@libs/server-elasticsearch'
import type { AssetSearch } from '~/domain/content/content.ports'

import { Logger, OnModuleDestroy } from '@nestjs/common'

/** How long a failure keeps quiet before the next one is logged again. */
const WARN_EVERY_MS = 60_000

/**
 * Asks Elasticsearch which assets match. Search is an extra, never a dependency: with no host
 * configured, or when Elasticsearch is down, slow or has no index yet, the answer is null and
 * the list falls back to matching titles in the database.
 */
export class ElasticsearchAssetSearch implements AssetSearch, OnModuleDestroy {
  private readonly logger = new Logger(ElasticsearchAssetSearch.name)
  private warnedAt = 0

  constructor(private readonly index: AssetSearchIndex | null) {}

  async matchingIds(organizationId: string, q: string): Promise<string[] | null> {
    if (!this.index) return null
    try {
      return await this.index.matchingIds(organizationId, q)
    } catch (error) {
      const now = Date.now()
      if (now - this.warnedAt >= WARN_EVERY_MS) {
        this.warnedAt = now
        this.logger.warn(`Search index did not answer: ${error instanceof Error ? error.message : String(error)}`)
      }
      return null
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.index?.close()
  }
}
