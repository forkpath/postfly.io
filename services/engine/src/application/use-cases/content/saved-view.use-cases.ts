import type { ContentAccess, ContentScope } from './content-access'
import type { SavedViewFilter } from '@libs/asset-contract'
import type { AssetRepository, SavedViewRepository } from '~/domain/content/content.ports'
import type { SavedViewChanges, SavedViewSnapshot } from '~/domain/content/saved-view.entity'

import { NO_PROJECT, SAVED_VIEW_MAX_PER_USER } from '@libs/asset-contract'

import { ContentError } from '~/domain/content/content.error'
import { SavedView } from '~/domain/content/saved-view.entity'

/** Saved views are private: every call is scoped to the organization and the user who owns the view. */
export class SavedViewUseCases {
  constructor(
    private readonly views: SavedViewRepository,
    private readonly assets: Pick<AssetRepository, 'ownsReferences'>,
    private readonly access: ContentAccess,
    private readonly newId: () => string,
    private readonly now: () => Date
  ) {}

  async create(scope: ContentScope, input: { name: string; filter: SavedViewFilter }): Promise<SavedViewSnapshot> {
    await this.access.authorize(scope, 'write')
    const view = SavedView.create({ id: this.newId(), ...scope, ...input, now: this.now() }).snapshot()
    await this.checkReferences(scope.organizationId, view.filter)
    const result = await this.views.create(view, SAVED_VIEW_MAX_PER_USER)
    if (result === 'duplicate') throw new ContentError('conflict', 'duplicate_name')
    if (result === 'limit') throw new ContentError('conflict', 'saved_view_limit')
    return result
  }

  async list(scope: ContentScope): Promise<SavedViewSnapshot[]> {
    await this.access.authorize(scope, 'read')
    return this.views.list(scope.organizationId, scope.userId)
  }

  async update(scope: ContentScope, id: string, changes: SavedViewChanges): Promise<SavedViewSnapshot> {
    await this.access.authorize(scope, 'write')
    const current = await this.views.find(scope.organizationId, scope.userId, id)
    if (!current) throw new ContentError('not_found')
    const next = SavedView.restore(current).revise(changes, this.now()).snapshot()
    if (changes.filter) await this.checkReferences(scope.organizationId, next.filter)
    const result = await this.views.update(next)
    if (result === 'missing') throw new ContentError('not_found')
    if (result === 'duplicate') throw new ContentError('conflict', 'duplicate_name')
    return next
  }

  async remove(scope: ContentScope, id: string): Promise<{ id: string }> {
    await this.access.authorize(scope, 'write')
    if (!(await this.views.remove(scope.organizationId, scope.userId, id))) throw new ContentError('not_found')
    return { id }
  }

  /** A view may only point at projects and tags of its own organization. */
  private async checkReferences(organizationId: string, filter: SavedViewFilter): Promise<void> {
    const projectId = filter.projectId === undefined || filter.projectId === NO_PROJECT ? null : filter.projectId
    if (!(await this.assets.ownsReferences(organizationId, projectId, filter.tagIds ?? []))) {
      throw new ContentError('invalid', 'unknown_project_or_tag')
    }
  }
}
