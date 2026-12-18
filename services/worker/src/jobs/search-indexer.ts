import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common'

import { DocContentDao } from '@libs/mongo-dao'
import { PrismaService } from '@libs/pg-dao'
import { ASSET_SEARCH_INDEX, AssetSearchDocument, AssetSearchIndex } from '@libs/server-elasticsearch'

import { schedulerEnabled } from './job-queues'

const positive = (value: string | undefined, fallback: number) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

/**
 * Each pass re-reads this far behind the newest change the index holds: a transaction that set
 * updated_at early and committed late would otherwise slip past the watermark.
 */
export const SEARCH_INDEX_OVERLAP_MS = 30_000
/** A full pass leaves documents written this recently alone, in case another process wrote them. */
export const SEARCH_INDEX_REMOVAL_MARGIN_MS = 5 * 60_000
/** Body text of a document beyond this many characters is not searchable. */
export const SEARCH_INDEX_BODY_LIMIT = 200_000

interface AssetRow {
  id: string
  organizationId: string
  title: string
  updatedAt: Date
  project: { name: string } | null
  tags: Array<{ tag: { name: string } }>
  versions: Array<{ storageKey: string }>
  /** Present for documents written in the editor; their body text lives beside the stored state. */
  doc: { assetId: string } | null
}

export function toSearchDocument(row: AssetRow, syncedAt: Date, body?: string): AssetSearchDocument {
  // The last key segment of an original is the uploaded file name.
  const fileNames = row.versions.map(version => version.storageKey.slice(version.storageKey.lastIndexOf('/') + 1))
  return {
    id: row.id,
    organizationId: row.organizationId,
    title: row.title,
    text: [
      row.title,
      ...fileNames,
      ...(row.project ? [row.project.name] : []),
      ...row.tags.map(link => link.tag.name),
      ...(body ? [body.slice(0, SEARCH_INDEX_BODY_LIMIT)] : [])
    ],
    updatedAt: row.updatedAt,
    syncedAt
  }
}

/**
 * Keeps the search index in step with the asset table by polling: every change to an asset (and
 * to the name of its project or tags) moves its updated_at, so reading rows past the newest
 * updated_at the index holds picks up everything; a document's body text arrives the same way,
 * because the doc.changed handler moves updated_at after deriving it. Documents are written by asset id, so reading a
 * row twice, two workers indexing at once, or a crash halfway only repeats a write. A full pass
 * after start-up and once a day rebuilds from the first row and drops documents of assets that
 * no longer exist. The index is a copy: losing it costs one full pass.
 */
@Injectable()
export class SearchIndexer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SearchIndexer.name)
  private readonly intervalMs = positive(process.env['WORKER_SEARCH_INDEX_INTERVAL_MS'], 3000)
  private readonly fullEveryMs = positive(process.env['WORKER_SEARCH_FULL_SYNC_INTERVAL_MS'], 24 * 60 * 60 * 1000)
  private timer?: NodeJS.Timeout
  private running = false
  private lastFullAt?: number
  private failing = false

  constructor(
    private readonly prisma: PrismaService,
    private readonly contents: DocContentDao,
    @Inject(ASSET_SEARCH_INDEX) private readonly index: AssetSearchIndex | null
  ) {}

  onApplicationBootstrap(): void {
    if (!this.index || !schedulerEnabled()) return
    this.timer = setInterval(() => void this.tick(new Date()), this.intervalMs)
    this.timer.unref()
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer)
    await this.index?.close()
  }

  /** One scheduled pass; a failure is logged once until the next success and retried on the next tick. */
  async tick(now: Date): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      const full = this.lastFullAt === undefined || now.getTime() - this.lastFullAt >= this.fullEveryMs
      const { indexed, removed } = await this.sync(now, full)
      if (full) {
        this.lastFullAt = now.getTime()
        this.logger.log(`Search index rebuilt: ${indexed} asset(s) written, ${removed} stale document(s) removed`)
      }
      this.failing = false
    } catch (error) {
      if (!this.failing) {
        this.logger.error(`Search indexing failed: ${error instanceof Error ? error.message : String(error)}`)
      }
      this.failing = true
    } finally {
      this.running = false
    }
  }

  /** Writes every asset changed since the index last saw one (or every asset, when `full`). */
  async sync(now: Date, full = false, batchSize = 500): Promise<{ indexed: number; removed: number }> {
    const index = this.index
    if (!index) return { indexed: 0, removed: 0 }
    await index.ensure()
    const newest = full ? null : await index.newestUpdatedAt()
    let after = { updatedAt: new Date(newest ? newest.getTime() - SEARCH_INDEX_OVERLAP_MS : 0), id: '' }
    let indexed = 0
    for (;;) {
      const rows: AssetRow[] = await this.prisma.asset.findMany({
        where: {
          OR: [{ updatedAt: { gt: after.updatedAt } }, { updatedAt: after.updatedAt, id: { gt: after.id } }]
        },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take: batchSize,
        select: {
          id: true,
          organizationId: true,
          title: true,
          updatedAt: true,
          project: { select: { name: true } },
          tags: { select: { tag: { select: { name: true } } } },
          versions: { where: { kind: 'original' }, select: { storageKey: true } },
          doc: { select: { assetId: true } }
        }
      })
      const last = rows[rows.length - 1]
      if (!last) break
      const bodies = await this.contents.texts(rows.filter(row => row.doc).map(row => row.id))
      await index.upsert(rows.map(row => toSearchDocument(row, now, bodies.get(row.id))))
      indexed += rows.length
      after = { updatedAt: last.updatedAt, id: last.id }
      if (rows.length < batchSize) break
    }
    if (!full) return { indexed, removed: 0 }
    await index.refresh()
    const removed = await index.removeNotSyncedSince(new Date(now.getTime() - SEARCH_INDEX_REMOVAL_MARGIN_MS))
    return { indexed, removed }
  }
}
