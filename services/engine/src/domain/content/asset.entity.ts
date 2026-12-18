import type { AssetSource, AssetStatus, AssetType, AssetVersionKind } from '@libs/asset-contract'

import { ASSET_TITLE_MAX_LENGTH, assetTypeFromMime, DOC_MIME } from '@libs/asset-contract'

import { ContentName } from './content-name.vo'
import { ContentError } from './content.error'

export interface AssetSnapshot {
  id: string
  organizationId: string
  userId: string
  type: AssetType
  title: string
  projectId: string | null
  source: AssetSource
  sourceUrl: string | null
  sourceTitle: string | null
  status: AssetStatus
  mime: string
  sizeBytes: number
  durationMs: number | null
  width: number | null
  height: number | null
  tagIds: string[]
  /** The earlier asset that holds the same file, set by the ingest job. */
  duplicateOfId: string | null
  /** Storage key of the thumbnail rendition, once the ingest job drew one. */
  thumbnailKey: string | null
  /** Set while the asset is in the trash. */
  deletedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface AssetVersionSnapshot {
  id: string
  assetId: string
  organizationId: string
  userId: string
  kind: AssetVersionKind
  storageKey: string
  mime: string
  sizeBytes: number
  params: Record<string, unknown> | null
  createdByJobId: string | null
  createdAt: Date
}

export interface AssetChanges {
  title?: string
  projectId?: string | null
  tagIds?: string[]
}

export interface NewUploadedAsset {
  id: string
  versionId: string
  organizationId: string
  userId: string
  title: string
  mime: string
  sizeBytes: number
  storageKey: string
  projectId: string | null
  tagIds: string[]
  source: AssetSource
  sourceUrl: string | null
  sourceTitle: string | null
  now: Date
}

/** The file name without its extension makes a readable default title. */
export function titleFromFilename(filename: string): string {
  const stem = filename.replace(/\.[^./\\]{1,10}$/, '').trim()
  return (stem || filename).slice(0, ASSET_TITLE_MAX_LENGTH)
}

export class Asset {
  private constructor(private readonly state: AssetSnapshot) {}

  static restore(state: AssetSnapshot): Asset {
    return new Asset({ ...state, tagIds: [...state.tagIds] })
  }

  /** A finished upload becomes an asset that is still being processed, plus its immutable original version. */
  static fromUpload(input: NewUploadedAsset): { asset: Asset; original: AssetVersionSnapshot } {
    const type = assetTypeFromMime(input.mime)
    if (!type) throw new ContentError('invalid', 'unsupported_media_type')
    if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0)
      throw new ContentError('invalid', 'invalid_size')
    const asset = new Asset({
      id: input.id,
      organizationId: input.organizationId,
      userId: input.userId,
      type,
      title: ContentName.create(input.title, ASSET_TITLE_MAX_LENGTH).value,
      projectId: input.projectId,
      source: input.source,
      sourceUrl: input.sourceUrl,
      sourceTitle: input.sourceTitle,
      status: 'processing',
      mime: input.mime,
      sizeBytes: input.sizeBytes,
      durationMs: null,
      width: null,
      height: null,
      tagIds: [...new Set(input.tagIds)],
      duplicateOfId: null,
      thumbnailKey: null,
      deletedAt: null,
      createdAt: input.now,
      updatedAt: input.now
    })
    return {
      asset,
      original: {
        id: input.versionId,
        assetId: input.id,
        organizationId: input.organizationId,
        userId: input.userId,
        kind: 'original',
        storageKey: input.storageKey,
        mime: input.mime,
        sizeBytes: input.sizeBytes,
        params: null,
        createdByJobId: null,
        createdAt: input.now
      }
    }
  }

  /**
   * A new rich-text document. It has no file: its text lives in the collaboration store, so it is
   * ready at once and takes no storage here.
   */
  static newDocument(input: {
    id: string
    organizationId: string
    userId: string
    title: string
    projectId: string | null
    tagIds: string[]
    now: Date
  }): Asset {
    return new Asset({
      id: input.id,
      organizationId: input.organizationId,
      userId: input.userId,
      type: 'doc',
      title: ContentName.create(input.title, ASSET_TITLE_MAX_LENGTH).value,
      projectId: input.projectId,
      source: 'upload',
      sourceUrl: null,
      sourceTitle: null,
      status: 'ready',
      mime: DOC_MIME,
      sizeBytes: 0,
      durationMs: null,
      width: null,
      height: null,
      tagIds: [...new Set(input.tagIds)],
      duplicateOfId: null,
      thumbnailKey: null,
      deletedAt: null,
      createdAt: input.now,
      updatedAt: input.now
    })
  }

  /** An asset in the trash is frozen until it is restored. */
  revise(changes: AssetChanges, now: Date): Asset {
    if (this.state.deletedAt) throw new ContentError('conflict', 'asset_in_trash')
    if (changes.title === undefined && changes.projectId === undefined && changes.tagIds === undefined) {
      throw new ContentError('invalid', 'no_changes')
    }
    return new Asset({
      ...this.state,
      title:
        changes.title === undefined
          ? this.state.title
          : ContentName.create(changes.title, ASSET_TITLE_MAX_LENGTH).value,
      projectId: changes.projectId === undefined ? this.state.projectId : changes.projectId,
      tagIds: changes.tagIds === undefined ? this.state.tagIds : [...new Set(changes.tagIds)],
      updatedAt: now
    })
  }

  snapshot(): AssetSnapshot {
    return { ...this.state, tagIds: [...this.state.tagIds] }
  }
}
