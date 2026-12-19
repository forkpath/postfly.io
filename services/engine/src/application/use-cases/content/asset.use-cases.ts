import type { ContentAccess, ContentScope } from './content-access'
import type { IngestUrlInput, IngestVideoInput, JobType, Usage, VideoSiteRule } from '@libs/asset-contract'
import type { AssetChanges, AssetSnapshot, AssetVersionSnapshot } from '~/domain/content/asset.entity'
import type {
  AssetFilter,
  AssetRepository,
  AssetSearch,
  ContentEventPublisher,
  DocTextStore,
  JobFilter,
  JobRepository,
  JobView,
  MultipartStorage,
  Page,
  PageRequest
} from '~/domain/content/content.ports'

import { ASSET_BATCH_MAX, ASSET_TYPES, matchVideoSite } from '@libs/asset-contract'

import { Asset } from '~/domain/content/asset.entity'
import { ContentError } from '~/domain/content/content.error'
import { Job } from '~/domain/content/job.entity'

function checkPage(page: PageRequest) {
  if (!Number.isInteger(page.limit) || page.limit < 1 || page.limit > 100)
    throw new ContentError('invalid', 'invalid_limit')
}

export type AssetBatchAction =
  | { type: 'move'; projectId: string | null }
  | { type: 'addTags'; tagIds: string[] }
  | { type: 'removeTags'; tagIds: string[] }
  | { type: 'trash' }
  | { type: 'restore' }
  | { type: 'purge' }

function checkFilter(filter: AssetFilter) {
  if (filter.createdFrom && filter.createdTo && filter.createdFrom >= filter.createdTo) {
    throw new ContentError('invalid', 'invalid_range')
  }
}

/** An asset as a client sees it: the thumbnail is a signed URL, never a storage key. */
export interface AssetView extends AssetSnapshot {
  thumbnailUrl: string | null
}

/**
 * Thumbnail URLs are signed as of the start of the current window and live for two windows,
 * so a list returns the same URL for up to an hour (browsers can cache the image) and a URL
 * handed out at the end of a window still works for another hour.
 */
export const THUMBNAIL_URL_WINDOW_SECONDS = 60 * 60
export const DOWNLOAD_URL_TTL_SECONDS = 15 * 60

export interface VersionDownload {
  url: string
  expiresAt: Date
}

export class AssetUseCases {
  constructor(
    private readonly assets: AssetRepository,
    private readonly storage: Pick<MultipartStorage, 'remove' | 'signRead'>,
    private readonly access: ContentAccess,
    private readonly now: () => Date,
    private readonly search: AssetSearch,
    private readonly docText: Pick<DocTextStore, 'removeAll'>
  ) {}

  /** How much the organization keeps: every asset type is listed, also the ones it has none of. */
  async usage(scope: ContentScope): Promise<Usage> {
    await this.access.authorize(scope, 'read')
    const rows = await this.assets.usage(scope.organizationId)
    const byType = ASSET_TYPES.map(type => {
      const row = rows.find(candidate => candidate.type === type)
      return { type, count: row?.count ?? 0, bytes: row?.bytes ?? 0 }
    })
    return {
      assetCount: byType.reduce((sum, entry) => sum + entry.count, 0),
      trashedCount: rows.reduce((sum, row) => sum + row.trashed, 0),
      storageBytes: byType.reduce((sum, entry) => sum + entry.bytes, 0),
      byType
    }
  }

  /**
   * A text query matches titles in the database and, when the search index answers, whatever the
   * index matched as well (file names, project and tag names, words in any order). Results stay
   * newest first either way, and an asset the index has not caught up with is still found by title.
   */
  async list(scope: ContentScope, filter: AssetFilter, page: PageRequest): Promise<Page<AssetView>> {
    await this.access.authorize(scope, 'read')
    checkPage(page)
    checkFilter(filter)
    const searchIds = filter.q ? await this.search.matchingIds(scope.organizationId, filter.q) : null
    const found = await this.assets.list(scope.organizationId, searchIds ? { ...filter, searchIds } : filter, page)
    return { items: await Promise.all(found.items.map(asset => this.view(asset))), nextCursor: found.nextCursor }
  }

  async get(scope: ContentScope, id: string): Promise<{ asset: AssetView; versions: AssetVersionSnapshot[] }> {
    await this.access.authorize(scope, 'read')
    const asset = await this.view(await this.require(scope.organizationId, id))
    return { asset, versions: await this.assets.listVersions(scope.organizationId, id) }
  }

  /** A short-lived URL for one version's file. Trashed assets stay readable until they are purged. */
  async download(
    scope: ContentScope,
    id: string,
    versionId: string,
    disposition: 'attachment' | 'inline'
  ): Promise<VersionDownload> {
    await this.access.authorize(scope, 'read')
    const version = await this.assets.findVersion(scope.organizationId, id, versionId)
    if (!version) throw new ContentError('not_found')
    const signedAt = this.now()
    const url = await this.storage.signRead(version.storageKey, {
      signedAt,
      expiresInSeconds: DOWNLOAD_URL_TTL_SECONDS,
      // The last key segment is the uploaded (or generated) file name.
      download: { filename: version.storageKey.slice(version.storageKey.lastIndexOf('/') + 1), disposition }
    })
    return { url, expiresAt: new Date(signedAt.getTime() + DOWNLOAD_URL_TTL_SECONDS * 1000) }
  }

  async update(scope: ContentScope, id: string, changes: AssetChanges): Promise<AssetView> {
    await this.access.authorize(scope, 'write')
    const next = Asset.restore(await this.require(scope.organizationId, id))
      .revise(changes, this.now())
      .snapshot()
    const projectId = changes.projectId === undefined ? null : next.projectId
    const tagIds = changes.tagIds === undefined ? [] : next.tagIds
    if (!(await this.assets.ownsReferences(scope.organizationId, projectId, tagIds))) {
      throw new ContentError('invalid', 'unknown_project_or_tag')
    }
    if (!(await this.assets.update(scope.organizationId, next))) throw new ContentError('not_found')
    return this.view(next)
  }

  /** Deleting moves the asset to the trash; its files stay until it is purged. */
  async remove(scope: ContentScope, id: string): Promise<{ id: string }> {
    await this.access.authorize(scope, 'write')
    const [trashed] = await this.assets.trash(scope.organizationId, [id], this.now())
    if (!trashed) throw new ContentError('not_found')
    return { id }
  }

  async restore(scope: ContentScope, id: string): Promise<AssetView> {
    await this.access.authorize(scope, 'write')
    const [restored] = await this.assets.restore(scope.organizationId, [id], this.now())
    if (!restored) throw new ContentError('not_found')
    return this.view(await this.require(scope.organizationId, id))
  }

  /** Only an asset already in the trash can be removed for good. */
  async purge(scope: ContentScope, id: string): Promise<{ id: string }> {
    await this.access.authorize(scope, 'write')
    const [purged] = await this.purgeMany(scope.organizationId, [id])
    if (!purged) throw new ContentError('not_found')
    return { id }
  }

  /** Applies one action to many assets and returns the ids it applied to. */
  async batch(scope: ContentScope, ids: string[], action: AssetBatchAction): Promise<string[]> {
    await this.access.authorize(scope, 'write')
    const unique = [...new Set(ids)]
    if (unique.length === 0 || unique.length > ASSET_BATCH_MAX) throw new ContentError('invalid', 'invalid_batch')
    const { organizationId } = scope
    switch (action.type) {
      case 'move':
        await this.requireReferences(organizationId, action.projectId, [])
        return this.assets.move(organizationId, unique, action.projectId, this.now())
      case 'addTags':
        await this.requireReferences(organizationId, null, action.tagIds)
        return this.assets.addTags(organizationId, scope.userId, unique, [...new Set(action.tagIds)], this.now())
      case 'removeTags':
        return this.assets.removeTags(organizationId, unique, [...new Set(action.tagIds)], this.now())
      case 'trash':
        return this.assets.trash(organizationId, unique, this.now())
      case 'restore':
        return this.assets.restore(organizationId, unique, this.now())
      case 'purge':
        return this.purgeMany(organizationId, unique)
    }
  }

  private async purgeMany(organizationId: string, ids: string[]): Promise<string[]> {
    const purged = await this.assets.purge(organizationId, ids)
    // Rows go first: a leftover object is invisible, a row without its object is a broken asset.
    await this.storage.remove(purged.versions.map(version => version.storageKey))
    // A purged document also leaves its text and saved versions behind in the document store.
    await this.docText.removeAll(purged.ids)
    return purged.ids
  }

  private async view(asset: AssetSnapshot): Promise<AssetView> {
    if (!asset.thumbnailKey) return { ...asset, thumbnailUrl: null }
    const windowMs = THUMBNAIL_URL_WINDOW_SECONDS * 1000
    const thumbnailUrl = await this.storage.signRead(asset.thumbnailKey, {
      signedAt: new Date(Math.floor(this.now().getTime() / windowMs) * windowMs),
      expiresInSeconds: THUMBNAIL_URL_WINDOW_SECONDS * 2
    })
    return { ...asset, thumbnailUrl }
  }

  private async requireReferences(organizationId: string, projectId: string | null, tagIds: string[]) {
    if (!(await this.assets.ownsReferences(organizationId, projectId, tagIds))) {
      throw new ContentError('invalid', 'unknown_project_or_tag')
    }
  }

  private async require(organizationId: string, id: string): Promise<AssetSnapshot> {
    const asset = await this.assets.find(organizationId, id)
    if (!asset) throw new ContentError('not_found')
    return asset
  }
}

export interface IngestImageRequest {
  /** Chosen by the client, so a repeated request is recognised. */
  id: string
  url: string
  sourceUrl?: string
  sourceTitle?: string
  projectId?: string | null
  tagIds?: string[]
  correlationId?: string
}

export interface IngestUrlRequest {
  /** Chosen by the client, so a repeated request is recognised. */
  id: string
  /** The link to collect: a web page or an image. */
  url: string
  sourceTitle?: string
  projectId?: string | null
  tagIds?: string[]
  correlationId?: string
}

export interface IngestVideoRequest {
  /** Chosen by the client, so a repeated request is recognised. */
  id: string
  /** The address of the video's page. */
  url: string
  sourceTitle?: string
  projectId?: string | null
  tagIds?: string[]
  correlationId?: string
}

export class JobUseCases {
  constructor(
    private readonly jobs: JobRepository,
    private readonly access: ContentAccess,
    private readonly events: Pick<ContentEventPublisher, 'jobQueued'>,
    private readonly now: () => Date,
    private readonly logger: { warn(message: string): void },
    private readonly references: Pick<AssetRepository, 'ownsReferences'>,
    /** The sites videos can be saved from right now; empty while the feature is switched off. */
    private readonly videoSites: { rules(): Promise<readonly VideoSiteRule[]> }
  ) {}

  /**
   * Runs a failed job again: back to queued under the same id, and its queue group is told. If the
   * broker cannot be reached the job stays queued and the worker's sweep picks it up.
   */
  async retry(scope: ContentScope, id: string): Promise<JobView> {
    await this.access.authorize(scope, 'write')
    const job = await this.jobs.find(scope.organizationId, id)
    if (!job) throw new ContentError('not_found')
    // A running job also goes back to queued between attempts, so the entity allows that move; a person may only retry a failed one.
    if (job.status !== 'failed') throw new ContentError('conflict', 'job_not_failed')
    const queued = Job.restore(job).retry(this.now()).snapshot()
    if (!(await this.jobs.requeue(queued))) throw new ContentError('conflict', 'job_not_failed')
    try {
      await this.events.jobQueued(
        { userId: scope.userId, organizationId: scope.organizationId, correlationId: '' },
        { id: queued.id, type: queued.type }
      )
    } catch (error) {
      this.logger.warn(
        `job.dispatch for ${queued.id} was not published and will be re-dispatched: ${error instanceof Error ? error.message : String(error)}`
      )
    }
    return { ...queued, assetTitle: job.assetTitle }
  }

  /**
   * Queues the download of an image from the public web into the library. Nothing is fetched here:
   * the worker does it, behind its guard against private addresses. The client chose the job's id,
   * so the same request sent twice queues one download.
   */
  async ingestImage(scope: ContentScope, input: IngestImageRequest): Promise<{ jobId: string }> {
    await this.access.authorize(scope, 'write')
    const filing = await this.filing(scope, input)
    return this.queue(scope, input, 'ingest.image', {
      url: input.url,
      sourceUrl: input.sourceUrl ?? null,
      sourceTitle: input.sourceTitle || null,
      ...filing
    })
  }

  /**
   * Queues the collection of a link shared from a phone: the worker fetches it and makes a document
   * of a page, or an image of an image. Nothing is fetched here. The client chose the job's id, so
   * the same request sent twice queues one job.
   */
  async ingestUrl(scope: ContentScope, input: IngestUrlRequest): Promise<{ jobId: string }> {
    await this.access.authorize(scope, 'write')
    const filing = await this.filing(scope, input)
    const jobInput: IngestUrlInput = { url: input.url, sourceTitle: input.sourceTitle || null, ...filing }
    return this.queue(scope, input, 'ingest.url', jobInput)
  }

  /**
   * Queues the download of the video on a page of one of the supported sites. Refused unless that
   * site is switched on (all of them start off), so a client cannot ask for more than the banner
   * offers. The worker checks the switch again when it runs the job.
   */
  async ingestVideo(scope: ContentScope, input: IngestVideoRequest): Promise<{ jobId: string }> {
    await this.access.authorize(scope, 'write')
    const rule = matchVideoSite(await this.videoSites.rules(), input.url)
    if (!rule) throw new ContentError('invalid', 'site_not_enabled')
    const filing = await this.filing(scope, input)
    const jobInput: IngestVideoInput = {
      url: input.url,
      site: rule.site,
      sourceTitle: input.sourceTitle || null,
      ...filing
    }
    return this.queue(scope, input, 'ingest.video', jobInput)
  }

  private async filing(
    scope: ContentScope,
    input: { projectId?: string | null; tagIds?: string[] }
  ): Promise<{ projectId: string | null; tagIds: string[] }> {
    const projectId = input.projectId ?? null
    const tagIds = [...new Set(input.tagIds ?? [])]
    if (!(await this.references.ownsReferences(scope.organizationId, projectId, tagIds))) {
      throw new ContentError('invalid', 'unknown_project_or_tag')
    }
    return { projectId, tagIds }
  }

  private async queue(
    scope: ContentScope,
    request: { id: string; correlationId?: string },
    type: JobType,
    input: Record<string, unknown>
  ): Promise<{ jobId: string }> {
    const job = Job.queue({
      id: request.id,
      organizationId: scope.organizationId,
      userId: scope.userId,
      type,
      assetId: null,
      now: this.now()
    }).snapshot()
    const outcome = await this.jobs.createQueued(job, input)
    if (outcome === 'taken') throw new ContentError('conflict', 'id_in_use')
    if (outcome === 'created') {
      try {
        await this.events.jobQueued(
          { userId: scope.userId, organizationId: scope.organizationId, correlationId: request.correlationId ?? '' },
          { id: job.id, type: job.type }
        )
      } catch (error) {
        this.logger.warn(
          `job.dispatch for ${job.id} was not published and will be re-dispatched: ${error instanceof Error ? error.message : String(error)}`
        )
      }
    }
    return { jobId: job.id }
  }

  async list(scope: ContentScope, filter: JobFilter, page: PageRequest): Promise<Page<JobView>> {
    await this.access.authorize(scope, 'read')
    checkPage(page)
    return this.jobs.list(scope.organizationId, filter, page)
  }

  async get(scope: ContentScope, id: string): Promise<JobView> {
    await this.access.authorize(scope, 'read')
    const job = await this.jobs.find(scope.organizationId, id)
    if (!job) throw new ContentError('not_found')
    return job
  }
}
