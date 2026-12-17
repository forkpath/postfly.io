import type { JobHandler } from './job-runner'
import type { JobRow } from './job.store'
import type { MediaPreviewer } from './media-preview'

import { Inject, Injectable } from '@nestjs/common'

import { PrismaService } from '@libs/pg-dao'

import { PermanentJobError } from './job.error'
import { MEDIA_PREVIEWER, needsPreview, previewTimeoutMs } from './media-preview'
import { ObjectStorage } from './object-storage'
import { saveRendition } from './rendition'

/**
 * media.make-preview: transcodes a version of a video (or of audio browsers do not play) that every
 * client can play and seek in, and stores it as the asset's `preview` rendition. The asset is usable
 * without it, so a failure here leaves the asset as it is.
 */
@Injectable()
export class MediaPreviewJob implements JobHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
    @Inject(MEDIA_PREVIEWER) private readonly previewer: MediaPreviewer
  ) {}

  async run(job: JobRow, report: (progress: number) => Promise<void>): Promise<void> {
    if (!job.assetId) throw new PermanentJobError('asset_missing', 'The job has no asset')
    const asset = await this.prisma.asset.findFirst({
      where: { id: job.assetId, organizationId: job.organizationId },
      select: {
        id: true,
        type: true,
        mime: true,
        userId: true,
        durationMs: true,
        versions: { where: { kind: 'original' }, take: 1, select: { storageKey: true } }
      }
    })
    const original = asset?.versions[0]
    if (!asset || !original) throw new PermanentJobError('asset_missing', 'The asset or its original no longer exists')
    if (!needsPreview(asset.type, asset.mime)) return

    // ffmpeg reads the original for as long as it runs, so the URL has to outlive the transcode.
    const expiresIn = Math.ceil(previewTimeoutMs(asset.durationMs) / 1000) + 300
    const url = await this.storage.signedReadUrl(original.storageKey, expiresIn)

    // Progress arrives many times a second; pass on whole steps of five, one write at a time.
    let reported = 0
    let writing: Promise<void> = Promise.resolve()
    const onProgress = (percent: number) => {
      const step = Math.min(90, Math.floor((percent * 0.9) / 5) * 5)
      if (step <= reported) return
      reported = step
      writing = writing.then(() => report(step)).catch(() => undefined)
    }

    const file = await this.previewer.preview(url, asset.type, asset.durationMs, onProgress)
    try {
      await writing
      await saveRendition(this.prisma, job, asset, {
        role: 'preview',
        filename: file.filename,
        mime: file.mime,
        sizeBytes: file.sizeBytes,
        write: storageKey => this.storage.putFile(storageKey, file.path, file.mime)
      })
      // Tells open clients and the search sync that the asset has something new.
      await this.prisma.asset.updateMany({
        where: { id: asset.id, organizationId: job.organizationId },
        data: { updatedAt: new Date() }
      })
    } finally {
      await file.dispose()
    }
  }
}
