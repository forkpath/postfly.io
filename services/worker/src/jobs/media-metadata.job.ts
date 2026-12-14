import type { JobHandler } from './job-runner'
import type { JobRow } from './job.store'
import type { MediaProbe } from './media-probe'

import { Inject, Injectable } from '@nestjs/common'

import { PrismaService } from '@libs/pg-dao'

import { PermanentJobError } from './job.error'
import { MEDIA_PROBE } from './media-probe'
import { ObjectStorageReader } from './object-storage.reader'

/** media.extract-metadata: reads dimensions and duration from the original and marks the asset ready. */
@Injectable()
export class MediaMetadataJob implements JobHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorageReader,
    @Inject(MEDIA_PROBE) private readonly probe: MediaProbe
  ) {}

  async run(job: JobRow, report: (progress: number) => Promise<void>): Promise<void> {
    if (!job.assetId) throw new PermanentJobError('asset_missing', 'The job has no asset')
    const asset = await this.prisma.asset.findFirst({
      where: { id: job.assetId, organizationId: job.organizationId },
      select: { id: true, type: true, versions: { where: { kind: 'original' }, take: 1, select: { storageKey: true } } }
    })
    const original = asset?.versions[0]
    if (!asset || !original) throw new PermanentJobError('asset_missing', 'The asset or its original no longer exists')

    // Text has no dimensions or duration; it is ready as soon as it is stored.
    const metadata =
      asset.type === 'doc'
        ? { width: null, height: null, durationMs: null }
        : await this.probe.probe(await this.storage.signedReadUrl(original.storageKey, 300), asset.type)
    await report(80)

    await this.prisma.asset.updateMany({
      where: { id: asset.id, organizationId: job.organizationId },
      data: { ...metadata, status: 'ready' }
    })
  }

  async failed(job: JobRow): Promise<void> {
    if (!job.assetId) return
    await this.prisma.asset.updateMany({
      where: { id: job.assetId, organizationId: job.organizationId, status: 'processing' },
      data: { status: 'failed' }
    })
  }
}
