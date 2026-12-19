import type { ContentAccess, ContentScope } from './content-access'
import type { AssetSource } from '@libs/asset-contract'
import type { AssetSnapshot } from '~/domain/content/asset.entity'
import type {
  AssetRepository,
  ContentEventPublisher,
  MultipartStorage,
  StoredPart,
  UploadSessionStore
} from '~/domain/content/content.ports'
import type { UploadSession } from '~/domain/content/upload-session'

import {
  assetStorageKey,
  assetTypeFromMime,
  planUploadParts,
  sanitizeUploadFilename,
  UPLOAD_MAX_FILE_SIZE,
  UPLOAD_MAX_SIGNED_PARTS
} from '@libs/asset-contract'

import { Asset, titleFromFilename } from '~/domain/content/asset.entity'
import { ContentError } from '~/domain/content/content.error'
import { Job } from '~/domain/content/job.entity'

export interface UploadPolicy {
  /** How long an unfinished upload can be resumed. */
  sessionTtlMs: number
  /** Lifetime of each presigned part URL. */
  partUrlTtlSeconds: number
}

export const DEFAULT_UPLOAD_POLICY: UploadPolicy = {
  sessionTtlMs: 24 * 60 * 60 * 1000,
  partUrlTtlSeconds: 60 * 60
}

export interface BeginUploadInput {
  filename: string
  mime: string
  sizeBytes: number
  title?: string
  projectId?: string | null
  tagIds?: string[]
  source: AssetSource
  sourceUrl?: string
  sourceTitle?: string
  /** The whole file as one part, for clients that hand the file to the system to send. */
  singlePart?: boolean
}

export interface UploadView {
  uploadId: string
  assetId: string
  partSize: number
  partCount: number
  expiresAt: Date
}

export interface UploadStatusView extends UploadView {
  uploadedParts: StoredPart[]
}

export interface CompletedUpload {
  asset: AssetSnapshot
  jobId: string
}

export interface UploadLogger {
  warn(message: string): void
}

function view(session: UploadSession): UploadView {
  return {
    uploadId: session.id,
    assetId: session.assetId,
    partSize: session.partSize,
    partCount: session.partCount,
    expiresAt: session.expiresAt
  }
}

export class UploadUseCases {
  constructor(
    private readonly sessions: UploadSessionStore,
    private readonly storage: MultipartStorage,
    private readonly assets: AssetRepository,
    private readonly events: Pick<ContentEventPublisher, 'assetCreated'>,
    private readonly access: ContentAccess,
    private readonly newId: () => string,
    private readonly now: () => Date,
    private readonly logger: UploadLogger,
    private readonly policy: UploadPolicy = DEFAULT_UPLOAD_POLICY
  ) {}

  /** Step 1: reserve ids and a storage upload; nothing is written to the database yet. */
  async begin(scope: ContentScope, input: BeginUploadInput): Promise<UploadView> {
    await this.access.authorize(scope, 'write')
    if (!assetTypeFromMime(input.mime)) throw new ContentError('invalid', 'unsupported_media_type')
    if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > UPLOAD_MAX_FILE_SIZE) {
      throw new ContentError('invalid', 'invalid_size')
    }
    const projectId = input.projectId ?? null
    const tagIds = [...new Set(input.tagIds ?? [])]
    if (!(await this.assets.ownsReferences(scope.organizationId, projectId, tagIds))) {
      throw new ContentError('invalid', 'unknown_project_or_tag')
    }

    const filename = sanitizeUploadFilename(input.filename)
    const assetId = this.newId()
    const versionId = this.newId()
    const storageKey = assetStorageKey({ organizationId: scope.organizationId, assetId, versionId, filename })
    const plan = planUploadParts(input.sizeBytes, { singlePart: input.singlePart })
    const { storageUploadId } = await this.storage.begin(storageKey, input.mime)
    const session: UploadSession = {
      id: this.newId(),
      organizationId: scope.organizationId,
      userId: scope.userId,
      assetId,
      versionId,
      storageKey,
      storageUploadId,
      filename,
      mime: input.mime,
      sizeBytes: input.sizeBytes,
      partSize: plan.partSize,
      partCount: plan.partCount,
      title: input.title ?? titleFromFilename(filename),
      projectId,
      tagIds,
      source: input.source,
      sourceUrl: input.sourceUrl ?? null,
      sourceTitle: input.sourceTitle ?? null,
      expiresAt: new Date(this.now().getTime() + this.policy.sessionTtlMs),
      completed: null
    }
    await this.sessions.save(session)
    return view(session)
  }

  /** Step 2, repeatable: presigned URLs for the parts the client is about to send. */
  async signParts(
    scope: ContentScope,
    uploadId: string,
    partNumbers: number[]
  ): Promise<Array<{ partNumber: number; url: string }>> {
    const session = await this.open(scope, uploadId)
    const unique = [...new Set(partNumbers)]
    if (unique.length === 0 || unique.length > UPLOAD_MAX_SIGNED_PARTS)
      throw new ContentError('invalid', 'invalid_parts')
    for (const partNumber of unique) {
      if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > session.partCount) {
        throw new ContentError('invalid', 'invalid_parts')
      }
    }
    return Promise.all(
      unique.map(async partNumber => ({
        partNumber,
        url: await this.storage.signPart(
          session.storageKey,
          session.storageUploadId,
          partNumber,
          this.policy.partUrlTtlSeconds
        )
      }))
    )
  }

  /** Resume: the plan plus what object storage already holds. */
  async status(scope: ContentScope, uploadId: string): Promise<UploadStatusView> {
    const session = await this.open(scope, uploadId)
    return {
      ...view(session),
      uploadedParts: await this.storage.listParts(session.storageKey, session.storageUploadId)
    }
  }

  /** Step 3: verify every part, assemble the object, then create the asset and its ingest job. */
  async complete(
    scope: ContentScope,
    uploadId: string,
    parts: Array<{ partNumber: number; etag: string }>,
    correlationId: string
  ): Promise<CompletedUpload> {
    const session = await this.require(scope, uploadId)
    if (session.completed) return this.completedResult(session, session.completed.jobId)

    const stored = new Map(
      (await this.storage.listParts(session.storageKey, session.storageUploadId)).map(part => [part.partNumber, part])
    )
    // Storage reports bare ETags; accept the quoted form browsers read from the response header.
    const claimed = new Map(parts.map(part => [part.partNumber, part.etag.replace(/^"|"$/g, '')]))
    let total = 0
    for (let partNumber = 1; partNumber <= session.partCount; partNumber += 1) {
      const part = stored.get(partNumber)
      if (!part || claimed.get(partNumber) !== part.etag) throw new ContentError('conflict', 'upload_incomplete')
      total += part.sizeBytes
    }
    if (claimed.size !== session.partCount || total !== session.sizeBytes) {
      throw new ContentError('conflict', 'upload_size_mismatch')
    }

    await this.storage.complete(
      session.storageKey,
      session.storageUploadId,
      [...claimed].map(([partNumber, etag]) => ({ partNumber, etag })).sort((a, b) => a.partNumber - b.partNumber)
    )
    const object = await this.storage.stat(session.storageKey)
    if (!object || object.sizeBytes !== session.sizeBytes) throw new ContentError('conflict', 'upload_size_mismatch')

    const now = this.now()
    const { asset, original } = Asset.fromUpload({
      id: session.assetId,
      versionId: session.versionId,
      organizationId: session.organizationId,
      userId: session.userId,
      title: session.title,
      mime: session.mime,
      sizeBytes: session.sizeBytes,
      storageKey: session.storageKey,
      projectId: session.projectId,
      tagIds: session.tagIds,
      source: session.source,
      sourceUrl: session.sourceUrl,
      sourceTitle: session.sourceTitle,
      now
    })
    const job = Job.queue({
      id: this.newId(),
      organizationId: session.organizationId,
      userId: session.userId,
      type: 'media.extract-metadata',
      assetId: session.assetId,
      now
    }).snapshot()
    const snapshot = asset.snapshot()
    // A project or tag may have been deleted while the bytes were in flight.
    if (!(await this.assets.ownsReferences(session.organizationId, snapshot.projectId, snapshot.tagIds))) {
      throw new ContentError('conflict', 'unknown_project_or_tag')
    }
    await this.assets.createUploaded(snapshot, original, job)
    await this.sessions.save({ ...session, completed: { assetId: snapshot.id, jobId: job.id } })

    try {
      await this.events.assetCreated(
        { userId: session.userId, organizationId: session.organizationId, correlationId },
        {
          assetId: snapshot.id,
          versionId: original.id,
          jobId: job.id,
          type: snapshot.type,
          source: snapshot.source,
          projectId: snapshot.projectId
        }
      )
    } catch (error) {
      // The queued job row is the durable record; the scheduler re-dispatches queued jobs.
      this.logger.warn(
        `asset.created for ${snapshot.id} was not published and will be re-dispatched: ${error instanceof Error ? error.message : String(error)}`
      )
    }
    return { asset: snapshot, jobId: job.id }
  }

  private async completedResult(session: UploadSession, jobId: string): Promise<CompletedUpload> {
    const asset = await this.assets.find(session.organizationId, session.assetId)
    if (!asset) throw new ContentError('not_found')
    return { asset, jobId }
  }

  /** A session that can still receive parts. */
  private async open(scope: ContentScope, uploadId: string): Promise<UploadSession> {
    const session = await this.require(scope, uploadId)
    if (session.completed) throw new ContentError('conflict', 'upload_completed')
    return session
  }

  private async require(scope: ContentScope, uploadId: string): Promise<UploadSession> {
    await this.access.authorize(scope, 'write')
    const session = await this.sessions.find(uploadId)
    // Another organization's or another member's upload is indistinguishable from a missing one.
    if (
      !session ||
      session.organizationId !== scope.organizationId ||
      session.userId !== scope.userId ||
      session.expiresAt.getTime() <= this.now().getTime()
    ) {
      throw new ContentError('not_found')
    }
    return session
  }
}
