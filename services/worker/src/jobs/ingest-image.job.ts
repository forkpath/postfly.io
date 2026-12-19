import { createHash } from 'node:crypto'
import type { JobHandler } from './job-runner'
import type { JobRow } from './job.store'
import type { PublicFetchOptions, PublicFetchResult } from './public-fetch'

import { Inject, Injectable } from '@nestjs/common'

import {
  ASSET_TITLE_MAX_LENGTH,
  assetStorageKey,
  assetTypeFromMime,
  INGEST_IMAGE_MAX_BYTES,
  ingestImageInputSchema
} from '@libs/asset-contract'
import { PrismaService } from '@libs/pg-dao'

import { JobDispatcher } from './job-dispatch'
import { PermanentJobError, TransientJobError } from './job.error'
import { ObjectStorage } from './object-storage'
import { PublicFetchError } from './public-fetch'

/** The download, as a dependency: the job is tested without the network. */
export type PublicFetch = (address: string, options: PublicFetchOptions) => Promise<PublicFetchResult>
export const PUBLIC_FETCH = Symbol('PublicFetch')

const FETCH_TIMEOUT_MS = 30_000

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/heic': 'heic',
  'image/tiff': 'tiff'
}

/** A name for the stored file: the last path segment of the address, with the extension of what was served. */
export function ingestedFilename(address: string, mime: string): string {
  const extension = EXTENSIONS[mime] ?? 'img'
  let stem: string
  try {
    stem = decodeURIComponent(new URL(address).pathname.split('/').pop() ?? '')
  } catch {
    stem = ''
  }
  stem = stem
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/[^\p{L}\p{N} ._-]/gu, '')
    .trim()
    .slice(0, 120)
  return `${stem || 'image'}.${extension}`
}

/**
 * Ids derived from the job's id, so a second attempt writes the same object and the same rows
 * instead of leaving a stray file behind.
 */
export function ingestedIds(jobId: string): { assetId: string; versionId: string } {
  const derive = (label: string) => {
    const hex = createHash('sha256').update(`${jobId}:${label}`).digest('hex')
    const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`
  }
  return { assetId: derive('asset'), versionId: derive('version') }
}

/**
 * The project and tags that were asked for and still exist in this organization: one deleted
 * while the job waited is left out rather than costing the capture.
 */
export async function existingFiling(
  prisma: Pick<PrismaService, 'project' | 'tag'>,
  organizationId: string,
  projectId: string | null,
  tagIds: readonly string[]
): Promise<{ projectId: string | null; tagIds: string[] }> {
  const [project, tags] = await Promise.all([
    projectId ? prisma.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true } }) : null,
    tagIds.length > 0
      ? prisma.tag.findMany({ where: { id: { in: [...tagIds] }, organizationId }, select: { id: true } })
      : []
  ])
  return { projectId: project?.id ?? null, tagIds: tags.map(tag => tag.id) }
}

/**
 * ingest.image: downloads an image from the public web on a person's behalf (a capture the
 * browser extension could not read inside the page) and adds it to the library like an upload:
 * the original goes to storage, the asset starts as processing, and the usual ingest job reads
 * its details. Running it again after it has made its asset changes nothing.
 */
@Injectable()
export class IngestImageJob implements JobHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
    private readonly dispatcher: JobDispatcher,
    @Inject(PUBLIC_FETCH) private readonly fetchPublic: PublicFetch
  ) {}

  async run(job: JobRow, report: (progress: number) => Promise<void>): Promise<void> {
    const { assetId, versionId } = ingestedIds(job.id)
    // An earlier attempt may have got as far as the asset and stopped before its ingest job.
    if (job.assetId === null) {
      const row = await this.prisma.job.findFirst({
        where: { id: job.id, organizationId: job.organizationId },
        select: { input: true }
      })
      const input = ingestImageInputSchema.safeParse(row?.input)
      if (!input.success) throw new PermanentJobError('invalid_input', 'The job does not say what to fetch')

      const file = await this.download(input.data.url, input.data.sourceUrl)
      await report(50)

      // Named after the address that was asked for, not where redirects ended, so a retry names it the same.
      const filename = ingestedFilename(input.data.url, file.contentType)
      const storageKey = assetStorageKey({ organizationId: job.organizationId, assetId, versionId, filename })
      await this.storage.put(storageKey, file.bytes, file.contentType)
      await report(80)

      const owner = { organizationId: job.organizationId, userId: job.userId }
      const filed = await existingFiling(this.prisma, job.organizationId, input.data.projectId, input.data.tagIds)
      await this.prisma.$transaction([
        this.prisma.asset.create({
          data: {
            id: assetId,
            ...owner,
            type: 'image',
            title: filename.replace(/\.[^.]+$/, '').slice(0, ASSET_TITLE_MAX_LENGTH),
            source: 'extension',
            sourceUrl: input.data.sourceUrl,
            sourceTitle: input.data.sourceTitle,
            projectId: filed.projectId,
            status: 'processing',
            mime: file.contentType,
            sizeBytes: BigInt(file.bytes.length)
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
            sizeBytes: BigInt(file.bytes.length)
          }
        }),
        this.prisma.job.updateMany({ where: { id: job.id, organizationId: job.organizationId }, data: { assetId } })
      ])
    }
    // The same job as after an upload: dimensions, duplicate check, thumbnail, then ready.
    await this.dispatcher.followUp(job, assetId, 'media.extract-metadata')
  }

  private async download(address: string, referer: string | null): Promise<PublicFetchResult> {
    try {
      return await this.fetchPublic(address, {
        maxBytes: INGEST_IMAGE_MAX_BYTES,
        timeoutMs: FETCH_TIMEOUT_MS,
        referer,
        accepts: contentType => assetTypeFromMime(contentType) === 'image'
      })
    } catch (error) {
      if (!(error instanceof PublicFetchError)) throw error
      throw error.retry
        ? new TransientJobError(error.code, error.message)
        : new PermanentJobError(error.code, error.message)
    }
  }
}
