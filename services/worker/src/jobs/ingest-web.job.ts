import { randomUUID } from 'node:crypto'
import type { PublicFetch } from './ingest-image.job'
import type { JobHandler } from './job-runner'
import type { JobRow } from './job.store'
import type { DocChangedPayload } from '@libs/asset-contract'
import type { ClipDraft, ClipImage } from '@libs/doc-schema/server'
import type { EventEnvelopeV1 } from '@libs/platform-contract'

import { Inject, Injectable, Logger } from '@nestjs/common'

import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'

import {
  ASSET_TITLE_MAX_LENGTH,
  assetStorageKey,
  assetTypeFromMime,
  DOC_CHANGED_EVENT,
  DOC_MIME,
  WEB_CLIP_MAX_BYTES,
  WEB_CLIP_MIME
} from '@libs/asset-contract'
import { docJsonToState } from '@libs/doc-schema'
import { readClip } from '@libs/doc-schema/server'
import { DocContentDao } from '@libs/mongo-dao'
import { Prisma, PrismaService } from '@libs/pg-dao'
import { PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'

import { ingestedFilename, ingestedIds, PUBLIC_FETCH } from './ingest-image.job'
import { JobDispatcher } from './job-dispatch'
import { PermanentJobError } from './job.error'
import { ObjectStorage } from './object-storage'
import { PublicFetchError } from './public-fetch'

export const CLIP_IMAGE_MAX_BYTES = 10 * 1024 * 1024
const IMAGE_TIMEOUT_MS = 15_000
/** All images of one clip together; what is not fetched by then is left out. */
const IMAGES_BUDGET_MS = 90_000

/**
 * True for a page snapshot that `ingest.web` turns into a document: one the extension uploaded
 * by clipping, or one `ingest.url` fetched for a link shared from a phone.
 */
export function isWebClip(asset: { source: string; mime: string }): boolean {
  return (
    (asset.source === 'extension' || asset.source === 'share') &&
    asset.mime.toLowerCase().replace(/;.*$/, '').trim() === WEB_CLIP_MIME
  )
}

function inlineImage(address: string): { bytes: Buffer; contentType: string } | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is.exec(address)
  if (!match?.[1] || match[2] === undefined) return null
  const bytes = Buffer.from(match[2], 'base64')
  return bytes.length > 0 ? { bytes, contentType: match[1].toLowerCase() } : null
}

/**
 * ingest.web: turns a clipped web page into a document. The extension uploaded a snapshot of the
 * page (or of the selection) like any file; this job reads the article out of it, saves the
 * images it shows as assets of their own, and makes the asset a document with those images
 * embedded. The snapshot stays as the asset's original, so the source can always be downloaded.
 * When it fails the asset stays what it was: the uploaded HTML file.
 */
@Injectable()
export class IngestWebJob implements JobHandler {
  private readonly logger = new Logger(IngestWebJob.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
    private readonly contents: DocContentDao,
    private readonly dispatcher: JobDispatcher,
    private readonly amqp: AmqpConnection,
    @Inject(PUBLIC_FETCH) private readonly fetchPublic: PublicFetch
  ) {}

  async run(job: JobRow, report: (progress: number) => Promise<void>): Promise<void> {
    if (!job.assetId) throw new PermanentJobError('asset_missing', 'The job has no asset')
    const asset = await this.prisma.asset.findFirst({
      where: { id: job.assetId, organizationId: job.organizationId },
      select: {
        id: true,
        userId: true,
        title: true,
        mime: true,
        source: true,
        sourceUrl: true,
        sourceTitle: true,
        projectId: true,
        doc: { select: { assetId: true } },
        versions: { where: { kind: 'original' }, take: 1, select: { storageKey: true } }
      }
    })
    const original = asset?.versions[0]
    if (!asset || !original) throw new PermanentJobError('asset_missing', 'The asset or its snapshot no longer exists')

    // An earlier attempt may have made the document and stopped before telling the indexer.
    if (!asset.doc) {
      if (!isWebClip(asset)) throw new PermanentJobError('clip_unreadable', 'The asset is not a clipped page')
      const snapshot = await this.storage.read(original.storageKey, WEB_CLIP_MAX_BYTES)
      if (!snapshot) throw new PermanentJobError('clip_too_large', 'The page is too large to turn into a document')
      let draft: ClipDraft
      try {
        draft = readClip(snapshot.toString('utf8'), asset.sourceUrl)
      } catch (error) {
        throw new PermanentJobError(
          'clip_unreadable',
          `The page could not be read: ${error instanceof Error ? error.message : String(error)}`
        )
      }
      await report(20)

      const embeds = new Map<number, { assetId: string; title: string | null }>()
      const deadline = Date.now() + IMAGES_BUDGET_MS
      for (const image of draft.images) {
        const assetId = Date.now() < deadline ? await this.saveImage(job, asset, image) : null
        if (assetId) embeds.set(image.index, { assetId, title: image.alt })
        await report(20 + Math.round((60 * (image.index + 1)) / draft.images.length))
      }

      const now = new Date()
      const title = (asset.sourceTitle?.trim() || draft.title || asset.title).slice(0, ASSET_TITLE_MAX_LENGTH)
      // The text is stored first: a document must never exist without the text it was made from.
      await this.contents.store({
        docId: asset.id,
        organizationId: job.organizationId,
        state: docJsonToState(draft.build(embeds)),
        now
      })
      try {
        await this.prisma.$transaction([
          this.prisma.doc.create({
            data: {
              assetId: asset.id,
              organizationId: job.organizationId,
              members: { create: { organizationId: job.organizationId, userId: asset.userId, role: 'owner' } }
            }
          }),
          this.prisma.asset.updateMany({
            where: { id: asset.id, organizationId: job.organizationId },
            data: { mime: DOC_MIME, title }
          })
        ])
      } catch (error) {
        // Two attempts overlapped and the other one made the document.
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error
      }
    }
    await report(90)
    await this.announce(job, asset.id)
  }

  /**
   * Saves one image of the page as an asset and returns its id; null when the image cannot be had
   * (blocked address, gone, not an image, too large), which costs the image and not the clip.
   */
  private async saveImage(
    job: JobRow,
    page: {
      userId: string
      source: string
      sourceUrl: string | null
      sourceTitle: string | null
      projectId: string | null
    },
    image: ClipImage
  ): Promise<string | null> {
    const { assetId, versionId } = ingestedIds(`${job.id}:image:${image.index}`)
    const owner = { organizationId: job.organizationId, userId: page.userId }
    const existing = await this.prisma.asset.findFirst({
      where: { id: assetId, organizationId: job.organizationId },
      select: { id: true }
    })
    if (!existing) {
      let file: { bytes: Buffer; contentType: string } | null
      const inline = image.url.startsWith('data:')
      try {
        file = inline
          ? inlineImage(image.url)
          : await this.fetchPublic(image.url, {
              maxBytes: CLIP_IMAGE_MAX_BYTES,
              timeoutMs: IMAGE_TIMEOUT_MS,
              referer: page.sourceUrl,
              accepts: contentType => assetTypeFromMime(contentType) === 'image'
            })
      } catch (error) {
        if (!(error instanceof PublicFetchError)) throw error
        this.logger.warn(`Clip ${job.assetId}: image ${image.index} left out (${error.code})`)
        return null
      }
      if (!file || file.bytes.length > CLIP_IMAGE_MAX_BYTES || assetTypeFromMime(file.contentType) !== 'image') {
        return null
      }
      const filename = ingestedFilename(inline ? 'https://inline.invalid/image' : image.url, file.contentType)
      const storageKey = assetStorageKey({ organizationId: job.organizationId, assetId, versionId, filename })
      await this.storage.put(storageKey, file.bytes, file.contentType)
      const size = { mime: file.contentType, sizeBytes: BigInt(file.bytes.length) }
      await this.prisma.$transaction([
        this.prisma.asset.create({
          data: {
            id: assetId,
            ...owner,
            ...size,
            type: 'image',
            title: (image.alt || filename.replace(/\.[^.]+$/, '')).slice(0, ASSET_TITLE_MAX_LENGTH),
            // The pictures came the way the page did: clipped in the browser or shared from a phone.
            source: page.source === 'share' ? 'share' : 'extension',
            sourceUrl: page.sourceUrl,
            sourceTitle: page.sourceTitle,
            // The pictures of an article are filed with it; its tags stay on the article alone.
            projectId: page.projectId,
            status: 'processing'
          }
        }),
        this.prisma.assetVersion.create({
          data: { id: versionId, assetId, ...owner, ...size, kind: 'original', storageKey }
        })
      ])
    }
    // Dimensions, duplicate check and thumbnail, as after an upload; queued at most once.
    await this.dispatcher.followUp(job, assetId, 'media.extract-metadata')
    return assetId
  }

  /** Tells the indexer there is text to read: word count and search follow from it. */
  private async announce(job: JobRow, docId: string): Promise<void> {
    const envelope: EventEnvelopeV1<DocChangedPayload> = {
      id: randomUUID(),
      type: DOC_CHANGED_EVENT,
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId: randomUUID(),
      actor: { userId: job.userId, organizationId: job.organizationId },
      payload: { docId }
    }
    await this.amqp.publish(PLATFORM_EVENT_EXCHANGE, DOC_CHANGED_EVENT, envelope, {
      persistent: true,
      contentType: 'application/json',
      messageId: envelope.id,
      correlationId: envelope.correlationId
    })
  }
}
