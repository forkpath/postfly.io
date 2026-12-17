import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common'

import { TRASH_RETENTION_DAYS } from '@libs/asset-contract'
import { PrismaService } from '@libs/pg-dao'

import { schedulerEnabled } from './job-queues'
import { ObjectStorageReader } from './object-storage.reader'

const DAY_MS = 24 * 60 * 60 * 1000

const positive = (value: string | undefined, fallback: number) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

/**
 * Removes assets that have sat in the trash for longer than the retention window, across all
 * organizations. Rows go first and objects second: a leftover object is invisible, while a row
 * without its object is a broken asset. Both deletes can run twice without harm, so two worker
 * processes sweeping at once, or a crash halfway, only costs a repeated delete.
 */
@Injectable()
export class TrashPurger implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TrashPurger.name)
  private readonly intervalMs = positive(process.env['WORKER_TRASH_PURGE_INTERVAL_MS'], 60 * 60 * 1000)
  private timer?: NodeJS.Timeout
  private sweeping = false

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorageReader
  ) {}

  onApplicationBootstrap(): void {
    if (!schedulerEnabled()) return
    this.timer = setInterval(() => void this.tick(), this.intervalMs)
    this.timer.unref()
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer)
  }

  private async tick(): Promise<void> {
    if (this.sweeping) return
    this.sweeping = true
    try {
      const count = await this.purge(new Date())
      if (count > 0) this.logger.log(`Purged ${count} asset(s) from the trash`)
    } catch (error) {
      this.logger.error(`Trash purge failed: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.sweeping = false
    }
  }

  /** Purges what was trashed more than the retention window before `now`; returns how many assets went. */
  async purge(now: Date, batchSize = 200, maxBatches = 50): Promise<number> {
    const cutoff = new Date(now.getTime() - TRASH_RETENTION_DAYS * DAY_MS)
    let purged = 0
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const expired = await this.prisma.asset.findMany({
        where: { deletedAt: { lt: cutoff } },
        orderBy: { deletedAt: 'asc' },
        take: batchSize,
        select: { id: true, versions: { select: { storageKey: true } } }
      })
      if (expired.length === 0) break
      // The guard on deletedAt keeps an asset that was restored a moment ago.
      const removed = await this.prisma.asset.deleteMany({
        where: { id: { in: expired.map(asset => asset.id) }, deletedAt: { lt: cutoff } }
      })
      const stillThere = new Set(
        (
          await this.prisma.asset.findMany({
            where: { id: { in: expired.map(asset => asset.id) } },
            select: { id: true }
          })
        ).map(asset => asset.id)
      )
      const keys = expired
        .filter(asset => !stillThere.has(asset.id))
        .flatMap(asset => asset.versions.map(version => version.storageKey))
      await this.storage.remove(keys)
      purged += removed.count
      if (expired.length < batchSize) break
    }
    return purged
  }
}
