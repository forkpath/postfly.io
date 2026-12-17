import type { ContentAccess, ContentScope } from './content-access'
import type { AssetChanges, AssetSnapshot, AssetVersionSnapshot } from '~/domain/content/asset.entity'
import type {
  AssetFilter,
  AssetRepository,
  JobFilter,
  JobRepository,
  MultipartStorage,
  Page,
  PageRequest
} from '~/domain/content/content.ports'
import type { JobSnapshot } from '~/domain/content/job.entity'

import { ASSET_BATCH_MAX } from '@libs/asset-contract'

import { Asset } from '~/domain/content/asset.entity'
import { ContentError } from '~/domain/content/content.error'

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

export class AssetUseCases {
  constructor(
    private readonly assets: AssetRepository,
    private readonly storage: Pick<MultipartStorage, 'remove'>,
    private readonly access: ContentAccess,
    private readonly now: () => Date
  ) {}

  async list(scope: ContentScope, filter: AssetFilter, page: PageRequest): Promise<Page<AssetSnapshot>> {
    await this.access.authorize(scope, 'read')
    checkPage(page)
    checkFilter(filter)
    return this.assets.list(scope.organizationId, filter, page)
  }

  async get(scope: ContentScope, id: string): Promise<{ asset: AssetSnapshot; versions: AssetVersionSnapshot[] }> {
    await this.access.authorize(scope, 'read')
    const asset = await this.require(scope.organizationId, id)
    return { asset, versions: await this.assets.listVersions(scope.organizationId, id) }
  }

  async update(scope: ContentScope, id: string, changes: AssetChanges): Promise<AssetSnapshot> {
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
    return next
  }

  /** Deleting moves the asset to the trash; its files stay until it is purged. */
  async remove(scope: ContentScope, id: string): Promise<{ id: string }> {
    await this.access.authorize(scope, 'write')
    const [trashed] = await this.assets.trash(scope.organizationId, [id], this.now())
    if (!trashed) throw new ContentError('not_found')
    return { id }
  }

  async restore(scope: ContentScope, id: string): Promise<AssetSnapshot> {
    await this.access.authorize(scope, 'write')
    const [restored] = await this.assets.restore(scope.organizationId, [id], this.now())
    if (!restored) throw new ContentError('not_found')
    return this.require(scope.organizationId, id)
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
    return purged.ids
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

export class JobUseCases {
  constructor(
    private readonly jobs: JobRepository,
    private readonly access: ContentAccess
  ) {}

  async list(scope: ContentScope, filter: JobFilter, page: PageRequest): Promise<Page<JobSnapshot>> {
    await this.access.authorize(scope, 'read')
    checkPage(page)
    return this.jobs.list(scope.organizationId, filter, page)
  }

  async get(scope: ContentScope, id: string): Promise<JobSnapshot> {
    await this.access.authorize(scope, 'read')
    const job = await this.jobs.find(scope.organizationId, id)
    if (!job) throw new ContentError('not_found')
    return job
  }
}
