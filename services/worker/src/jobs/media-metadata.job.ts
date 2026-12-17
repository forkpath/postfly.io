import { randomUUID } from 'node:crypto'
import type { JobHandler } from './job-runner'
import type { JobRow } from './job.store'
import type { MediaProbe } from './media-probe'
import type { MediaThumbnailer } from './media-thumbnail'

import { Inject, Injectable, Logger } from '@nestjs/common'

import { assetStorageKey } from '@libs/asset-contract'
import { PrismaService } from '@libs/pg-dao'

import { PermanentJobError } from './job.error'
import { MEDIA_PROBE } from './media-probe'
import { MEDIA_THUMBNAILER, THUMBNAIL_FILENAME, THUMBNAIL_MIME } from './media-thumbnail'
import { ObjectStorage } from './object-storage'

/**
 * media.extract-metadata, the ingest job of an upload: reads dimensions and duration, fingerprints
 * the original to spot duplicates, draws a thumbnail and marks the asset ready.
 */
@Injectable()
export class MediaMetadataJob implements JobHandler {
  private readonly logger = new Logger(MediaMetadataJob.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
    @Inject(MEDIA_PROBE) private readonly probe: MediaProbe,
    @Inject(MEDIA_THUMBNAILER) private readonly thumbnailer: MediaThumbnailer
  ) {}

  async run(job: JobRow, report: (progress: number) => Promise<void>): Promise<void> {
    if (!job.assetId) throw new PermanentJobError('asset_missing', 'The job has no asset')
    const asset = await this.prisma.asset.findFirst({
      where: { id: job.assetId, organizationId: job.organizationId },
      select: {
        id: true,
        type: true,
        userId: true,
        createdAt: true,
        versions: { where: { kind: 'original' }, take: 1, select: { storageKey: true } }
      }
    })
    const original = asset?.versions[0]
    if (!asset || !original) throw new PermanentJobError('asset_missing', 'The asset or its original no longer exists')

    // Text has no dimensions or duration.
    const metadata =
      asset.type === 'doc'
        ? { width: null, height: null, durationMs: null }
        : await this.probe.probe(await this.storage.signedReadUrl(original.storageKey, 300), asset.type)
    await report(40)

    const contentHash = await this.storage.sha256(original.storageKey)
    // The oldest other asset with the same bytes is the one this upload repeats; the trash does not count.
    const earlier = await this.prisma.asset.findFirst({
      where: {
        organizationId: job.organizationId,
        contentHash,
        deletedAt: null,
        id: { not: asset.id },
        createdAt: { lte: asset.createdAt }
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true }
    })
    await report(70)

    if (asset.type !== 'doc') await this.drawThumbnail(job, asset, original.storageKey, metadata.durationMs)
    await report(90)

    await this.prisma.asset.updateMany({
      where: { id: asset.id, organizationId: job.organizationId },
      data: { ...metadata, contentHash, duplicateOfId: earlier?.id ?? null, status: 'ready' }
    })
  }

  /**
   * A thumbnail is a convenience: when one cannot be drawn the asset is still usable, so the failure
   * is logged and the job goes on. A retried job overwrites the thumbnail it made before.
   */
  private async drawThumbnail(
    job: JobRow,
    asset: { id: string; type: 'image' | 'video' | 'audio' | 'doc'; userId: string },
    originalKey: string,
    durationMs: number | null
  ): Promise<void> {
    if (asset.type === 'doc') return
    try {
      const image = await this.thumbnailer.thumbnail(
        await this.storage.signedReadUrl(originalKey, 300),
        asset.type,
        durationMs
      )
      const existing = await this.prisma.assetVersion.findFirst({
        where: { assetId: asset.id, organizationId: job.organizationId, kind: 'rendition', createdByJobId: job.id },
        select: { id: true, storageKey: true }
      })
      const versionId = existing?.id ?? randomUUID()
      const storageKey =
        existing?.storageKey ??
        assetStorageKey({
          organizationId: job.organizationId,
          assetId: asset.id,
          versionId,
          filename: THUMBNAIL_FILENAME
        })
      await this.storage.put(storageKey, image, THUMBNAIL_MIME)
      const data = { mime: THUMBNAIL_MIME, sizeBytes: BigInt(image.length), params: { role: 'thumbnail' } }
      if (existing) {
        await this.prisma.assetVersion.update({ where: { id: existing.id }, data })
      } else {
        await this.prisma.assetVersion.create({
          data: {
            ...data,
            id: versionId,
            assetId: asset.id,
            organizationId: job.organizationId,
            userId: asset.userId,
            kind: 'rendition',
            storageKey,
            createdByJobId: job.id
          }
        })
      }
    } catch (error) {
      this.logger.warn(`No thumbnail for asset ${asset.id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async failed(job: JobRow): Promise<void> {
    if (!job.assetId) return
    await this.prisma.asset.updateMany({
      where: { id: job.assetId, organizationId: job.organizationId, status: 'processing' },
      data: { status: 'failed' }
    })
  }
}
