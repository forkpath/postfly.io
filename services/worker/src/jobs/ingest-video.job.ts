import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { JobHandler } from './job-runner'
import type { JobRow } from './job.store'
import type { VideoFetch, VideoFetchResult } from './video-fetch'
import type { IngestVideoInput } from '@libs/asset-contract'

import { Inject, Injectable } from '@nestjs/common'

import {
  ASSET_TITLE_MAX_LENGTH,
  assetStorageKey,
  enabledVideoSites,
  INGEST_VIDEO_MAX_BYTES,
  ingestVideoInputSchema,
  matchVideoSite,
  videoSiteRuleSchema
} from '@libs/asset-contract'
import { PrismaService } from '@libs/pg-dao'
import { resolveFeatureFlags } from '@libs/platform-contract'

import { existingFiling, ingestedIds } from './ingest-image.job'
import { JobDispatcher } from './job-dispatch'
import { PermanentJobError, TransientJobError } from './job.error'
import { ObjectStorage } from './object-storage'
import { VIDEO_FETCH, VideoFetchError } from './video-fetch'

const FETCH_TIMEOUT_MS = 30 * 60 * 1000

/**
 * ingest.video: downloads the video of a page on one of the supported sites on a person's behalf
 * and adds it to the library like an upload: the file goes to storage, the asset starts as
 * processing, and the usual ingest job reads its details and makes the preview. The site's switch
 * is checked again here, so switching a site off also stops what was already queued. Running the
 * job again after it has made its asset changes nothing.
 */
@Injectable()
export class IngestVideoJob implements JobHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
    private readonly dispatcher: JobDispatcher,
    @Inject(VIDEO_FETCH) private readonly fetchVideo: VideoFetch
  ) {}

  async run(job: JobRow, report: (progress: number) => Promise<void>): Promise<void> {
    const { assetId, versionId } = ingestedIds(job.id)
    // An earlier attempt may have got as far as the asset and stopped before its ingest job.
    if (job.assetId === null) {
      const row = await this.prisma.job.findFirst({
        where: { id: job.id, organizationId: job.organizationId },
        select: { input: true }
      })
      const input = ingestVideoInputSchema.safeParse(row?.input)
      if (!input.success) throw new PermanentJobError('invalid_input', 'The job does not say what to fetch')
      await this.requireEnabled(input.data)

      const directory = await mkdtemp(join(tmpdir(), 'postfly-video-'))
      try {
        const file = await this.download(input.data.url, directory)
        await report(60)

        // Always the same name, so another attempt writes the same object.
        const filename = `video.${file.path.split('.').pop() ?? 'mp4'}`
        const storageKey = assetStorageKey({ organizationId: job.organizationId, assetId, versionId, filename })
        await this.storage.putFile(storageKey, file.path, file.contentType)
        await report(90)

        const owner = { organizationId: job.organizationId, userId: job.userId }
        const filed = await existingFiling(this.prisma, job.organizationId, input.data.projectId, input.data.tagIds)
        const title = (file.title || input.data.sourceTitle || 'video').slice(0, ASSET_TITLE_MAX_LENGTH)
        await this.prisma.$transaction([
          this.prisma.asset.create({
            data: {
              id: assetId,
              ...owner,
              type: 'video',
              title,
              source: 'extension',
              sourceUrl: input.data.url,
              sourceTitle: input.data.sourceTitle,
              projectId: filed.projectId,
              status: 'processing',
              mime: file.contentType,
              sizeBytes: BigInt(file.sizeBytes)
            }
          }),
          this.prisma.assetTag.createMany({
            data: filed.tagIds.map(tagId => ({ assetId, tagId, ...owner }))
          }),
          this.prisma.assetVersion.create({
            data: {
              id: versionId,
              assetId,
              ...owner,
              kind: 'original',
              storageKey,
              mime: file.contentType,
              sizeBytes: BigInt(file.sizeBytes)
            }
          }),
          this.prisma.job.updateMany({ where: { id: job.id, organizationId: job.organizationId }, data: { assetId } })
        ])
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    }
    // The same job as after an upload: duration, dimensions, duplicate check, thumbnail, then ready.
    await this.dispatcher.followUp(job, assetId, 'media.extract-metadata')
  }

  /** The page must still belong to a site that is switched on, by the rules as they are now. */
  private async requireEnabled(input: IngestVideoInput): Promise<void> {
    const [overrides, stored] = await Promise.all([
      this.prisma.featureFlag.findMany({ select: { key: true, enabled: true } }),
      this.prisma.videoSiteRule.findMany({ select: { site: true, hosts: true, pages: true, player: true } })
    ])
    const rules = enabledVideoSites(
      resolveFeatureFlags(overrides),
      stored.flatMap(candidate => {
        const rule = videoSiteRuleSchema.safeParse(candidate)
        return rule.success ? [rule.data] : []
      })
    )
    if (!matchVideoSite(rules, input.url)) {
      throw new PermanentJobError('site_not_enabled', 'Saving videos from this site is switched off')
    }
  }

  private async download(address: string, directory: string): Promise<VideoFetchResult> {
    try {
      return await this.fetchVideo(address, {
        directory,
        maxBytes: INGEST_VIDEO_MAX_BYTES,
        timeoutMs: FETCH_TIMEOUT_MS
      })
    } catch (error) {
      if (!(error instanceof VideoFetchError)) throw error
      throw error.retry
        ? new TransientJobError(error.code, error.message)
        : new PermanentJobError(error.code, error.message)
    }
  }
}
