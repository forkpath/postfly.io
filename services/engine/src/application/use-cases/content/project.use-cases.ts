import type { ContentAccess, ContentScope } from './content-access'
import type { ProjectRepository, TagRepository } from '~/domain/content/content.ports'
import type { ProjectChanges, ProjectSnapshot, TagChanges, TagSnapshot } from '~/domain/content/project.entity'

import { ContentError } from '~/domain/content/content.error'
import { Project, Tag } from '~/domain/content/project.entity'

export class ProjectUseCases {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly access: ContentAccess,
    private readonly newId: () => string,
    private readonly now: () => Date
  ) {}

  async create(scope: ContentScope, input: { name: string; color?: string | null }): Promise<ProjectSnapshot> {
    await this.access.authorize(scope, 'write')
    const project = Project.create({ id: this.newId(), ...scope, ...input, now: this.now() }).snapshot()
    if (!(await this.projects.create(project))) throw new ContentError('conflict', 'duplicate_name')
    return project
  }

  async list(scope: ContentScope): Promise<ProjectSnapshot[]> {
    await this.access.authorize(scope, 'read')
    return this.projects.list(scope.organizationId)
  }

  async update(scope: ContentScope, id: string, changes: ProjectChanges): Promise<ProjectSnapshot> {
    await this.access.authorize(scope, 'write')
    const current = await this.projects.find(scope.organizationId, id)
    if (!current) throw new ContentError('not_found')
    const next = Project.restore(current).revise(changes, this.now()).snapshot()
    const result = await this.projects.update(scope.organizationId, next)
    if (result === 'missing') throw new ContentError('not_found')
    if (result === 'duplicate') throw new ContentError('conflict', 'duplicate_name')
    return next
  }

  /** Assets keep existing; they only lose the project reference. */
  async remove(scope: ContentScope, id: string): Promise<{ id: string }> {
    await this.access.authorize(scope, 'write')
    if (!(await this.projects.remove(scope.organizationId, id, this.now()))) throw new ContentError('not_found')
    return { id }
  }
}

export class TagUseCases {
  constructor(
    private readonly tags: TagRepository,
    private readonly access: ContentAccess,
    private readonly newId: () => string,
    private readonly now: () => Date
  ) {}

  async create(scope: ContentScope, input: { name: string; color?: string | null }): Promise<TagSnapshot> {
    await this.access.authorize(scope, 'write')
    const tag = Tag.create({ id: this.newId(), ...scope, ...input, now: this.now() }).snapshot()
    if (!(await this.tags.create(tag))) throw new ContentError('conflict', 'duplicate_name')
    return tag
  }

  async list(scope: ContentScope): Promise<TagSnapshot[]> {
    await this.access.authorize(scope, 'read')
    return this.tags.list(scope.organizationId)
  }

  async update(scope: ContentScope, id: string, changes: TagChanges): Promise<TagSnapshot> {
    await this.access.authorize(scope, 'write')
    const current = await this.tags.find(scope.organizationId, id)
    if (!current) throw new ContentError('not_found')
    const next = Tag.restore(current).revise(changes).snapshot()
    const result = await this.tags.update(scope.organizationId, next, this.now())
    if (result === 'missing') throw new ContentError('not_found')
    if (result === 'duplicate') throw new ContentError('conflict', 'duplicate_name')
    return next
  }

  async remove(scope: ContentScope, id: string): Promise<{ id: string }> {
    await this.access.authorize(scope, 'write')
    if (!(await this.tags.remove(scope.organizationId, id, this.now()))) throw new ContentError('not_found')
    return { id }
  }
}
