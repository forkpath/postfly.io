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

import { Asset } from '~/domain/content/asset.entity'
import { ContentError } from '~/domain/content/content.error'

function checkPage(page: PageRequest) {
  if (!Number.isInteger(page.limit) || page.limit < 1 || page.limit > 100)
    throw new ContentError('invalid', 'invalid_limit')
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

  async remove(scope: ContentScope, id: string): Promise<{ id: string }> {
    await this.access.authorize(scope, 'write')
    const versions = await this.assets.remove(scope.organizationId, id)
    if (!versions) throw new ContentError('not_found')
    // Rows go first: a leftover object is invisible, a row without its object is a broken asset.
    await this.storage.remove(versions.map(version => version.storageKey))
    return { id }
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
