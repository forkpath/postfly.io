import type { PublicFetch } from './ingest-image.job'
import type { JobHandler } from './job-runner'
import type { JobRow } from './job.store'
import type { PublicFetchResult } from './public-fetch'

import { Inject, Injectable } from '@nestjs/common'

import {
  ASSET_TITLE_MAX_LENGTH,
  assetStorageKey,
  assetTypeFromMime,
  INGEST_IMAGE_MAX_BYTES,
  ingestUrlInputSchema,
  WEB_CLIP_MAX_BYTES,
  WEB_CLIP_MIME,
  WEB_PAGE_MIMES
} from '@libs/asset-contract'
import { PrismaService } from '@libs/pg-dao'

import { existingFiling, ingestedFilename, ingestedIds, PUBLIC_FETCH } from './ingest-image.job'
import { JobDispatcher } from './job-dispatch'
import { PermanentJobError, TransientJobError } from './job.error'
import { ObjectStorage } from './object-storage'
import { PublicFetchError } from './public-fetch'

const FETCH_TIMEOUT_MS = 30_000
/** How far into a page a `<meta>` naming its character set is looked for. */
const CHARSET_SNIFF_BYTES = 4096

const isPage = (contentType: string) => WEB_PAGE_MIMES.includes(contentType)

/**
 * The text of a page. Many pages, Chinese ones in particular, are not UTF-8: the character set is
 * taken from the server's answer, else from the page's own `<meta>`, else UTF-8 is assumed. A name
 * that is not a known character set is read as UTF-8 rather than failing the collection.
 */
export function decodePage(bytes: Buffer, named: string | null | undefined): string {
  const head = bytes.subarray(0, CHARSET_SNIFF_BYTES).toString('latin1')
  const declared = /<meta[^>]+charset\s*=\s*["']?\s*([a-z0-9_.:-]+)/i.exec(head)?.[1]
  for (const label of [named, declared]) {
    if (!label) continue
    try {
      return new TextDecoder(label).decode(bytes)
    } catch {
      // Not a character set this runtime knows; try the next source.
    }
  }
  return new TextDecoder('utf-8').decode(bytes)
}

/** A file name for the stored page, after its site: `example.com.html`. */
export function pageFilename(address: string): string {
  let host = ''
  try {
    host = new URL(address).hostname.replace(/^www\./, '')
  } catch {
    // Named generically below.
  }
  return `${host.replace(/[^a-z0-9.-]/gi, '') || 'page'}.html`
}

/** What went wrong with the link, in this job's words: a share has no "image" the person asked for. */
function linkError(error: PublicFetchError): PermanentJobError | TransientJobError {
  if (error.retry) return new TransientJobError('url_failed', error.message)
  if (error.code === 'fetch_blocked') return new PermanentJobError('fetch_blocked', error.message)
  if (error.code === 'fetch_not_image') return new PermanentJobError('url_unsupported', error.message)
  if (error.code === 'fetch_too_large') return new PermanentJobError('url_too_large', error.message)
  return new PermanentJobError('url_failed', error.message)
}

/**
 * ingest.url: collects a link a person shared to Postfly from their phone. The link is fetched
 * behind the guard against private addresses. A web page is stored as a snapshot, exactly like a
 * page clipped by the browser extension, and the usual jobs then make a document of its article;
 * a link straight to an image becomes an image. Anything else is refused. Running the job again
 * after it has made its asset changes nothing.
 */
@Injectable()
export class IngestUrlJob implements JobHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
    private readonly dispatcher: JobDispatcher,
    @Inject(PUBLIC_FETCH) private readonly fetchPublic: PublicFetch
  ) {}

  async run(job: JobRow, report: (progress: number) => Promise<void>): Promise<void> {
    const { assetId, versionId } = ingestedIds(job.id)
    // An earlier attempt may have got as far as the asset and stopped before its follow-up job.
    if (job.assetId === null) {
      const row = await this.prisma.job.findFirst({
        where: { id: job.id, organizationId: job.organizationId },
        select: { input: true }
      })
      const input = ingestUrlInputSchema.safeParse(row?.input)
      if (!input.success) throw new PermanentJobError('invalid_input', 'The job does not say what to collect')

      const file = await this.download(input.data.url)
      await report(50)

      const page = isPage(file.contentType)
      if (page && file.bytes.length > WEB_CLIP_MAX_BYTES) {
        throw new PermanentJobError('url_too_large', 'The page is too large to turn into a document')
      }
      // A page is stored as UTF-8 whatever it was served as, so it reads the same wherever it is opened.
      const bytes = page ? Buffer.from(decodePage(file.bytes, file.charset), 'utf8') : file.bytes
      const mime = page ? WEB_CLIP_MIME : file.contentType
      // Named after the address that was asked for, not where redirects ended, so a retry names it the same.
      const filename = page ? pageFilename(input.data.url) : ingestedFilename(input.data.url, file.contentType)
      const storageKey = assetStorageKey({ organizationId: job.organizationId, assetId, versionId, filename })
      await this.storage.put(storageKey, bytes, page ? `${WEB_CLIP_MIME}; charset=utf-8` : mime)
      await report(80)

      const owner = { organizationId: job.organizationId, userId: job.userId }
      const filed = await existingFiling(this.prisma, job.organizationId, input.data.projectId, input.data.tagIds)
      const size = { mime, sizeBytes: BigInt(bytes.length) }
      await this.prisma.$transaction([
        this.prisma.asset.create({
          data: {
            id: assetId,
            ...owner,
            ...size,
            type: assetTypeFromMime(mime) ?? 'doc',
            title: (input.data.sourceTitle?.trim() || filename.replace(/\.[^.]+$/, '')).slice(
              0,
              ASSET_TITLE_MAX_LENGTH
            ),
            source: 'share',
            // Where the link led, after redirects: short links resolve to the page itself.
            sourceUrl: file.url,
            sourceTitle: input.data.sourceTitle,
            projectId: filed.projectId,
            status: 'processing'
          }
        }),
        this.prisma.assetTag.createMany({
          data: filed.tagIds.map(tagId => ({ assetId, tagId, ...owner }))
        }),
        this.prisma.assetVersion.create({
          data: { id: versionId, assetId, ...owner, ...size, kind: 'original', storageKey }
        }),
        this.prisma.job.updateMany({ where: { id: job.id, organizationId: job.organizationId }, data: { assetId } })
      ])
    }
    // The same job as after an upload. For a page it goes on to make the document (ingest.web).
    await this.dispatcher.followUp(job, assetId, 'media.extract-metadata')
  }

  private async download(address: string): Promise<PublicFetchResult> {
    try {
      return await this.fetchPublic(address, {
        maxBytes: INGEST_IMAGE_MAX_BYTES,
        timeoutMs: FETCH_TIMEOUT_MS,
        accept: 'text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.5',
        accepts: contentType => isPage(contentType) || assetTypeFromMime(contentType) === 'image'
      })
    } catch (error) {
      if (!(error instanceof PublicFetchError)) throw error
      throw linkError(error)
    }
  }
}
