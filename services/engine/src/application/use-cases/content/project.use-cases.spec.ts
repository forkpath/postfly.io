import type { ContentScope } from './content-access'
import type { ProjectSnapshot, TagSnapshot } from '~/domain/content/project.entity'

import { describe, expect, it, vi } from 'vitest'

import { ContentError } from '~/domain/content/content.error'

import { ProjectUseCases, TagUseCases } from './project.use-cases'

const now = new Date('2026-12-15T08:00:00.000Z')
const scope: ContentScope = { userId: 'user-1', organizationId: 'org-1' }

async function reason(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    if (error instanceof ContentError) return `${error.code}:${error.reason}`
    throw error
  }
  throw new Error('Expected a ContentError')
}

/** An in-memory repository with the same uniqueness and tenancy rules as the database. */
function repository<T extends { id: string; organizationId: string; name: string }>() {
  const rows: T[] = []
  const duplicate = (candidate: T) =>
    rows.some(
      row => row.id !== candidate.id && row.organizationId === candidate.organizationId && row.name === candidate.name
    )
  return {
    rows,
    create: vi.fn(async (row: T) => {
      if (duplicate(row)) return false
      rows.push(row)
      return true
    }),
    list: vi.fn(async (organizationId: string) => rows.filter(row => row.organizationId === organizationId)),
    find: vi.fn(
      async (organizationId: string, id: string) =>
        rows.find(row => row.organizationId === organizationId && row.id === id) ?? null
    ),
    update: vi.fn(async (organizationId: string, next: T) => {
      const index = rows.findIndex(row => row.organizationId === organizationId && row.id === next.id)
      if (index < 0) return 'missing' as const
      if (duplicate(next)) return 'duplicate' as const
      rows[index] = next
      return 'updated' as const
    }),
    remove: vi.fn(async (organizationId: string, id: string) => {
      const index = rows.findIndex(row => row.organizationId === organizationId && row.id === id)
      if (index < 0) return false
      rows.splice(index, 1)
      return true
    })
  }
}

function harness() {
  let counter = 0
  const member = { allowed: true }
  const access = {
    authorize: vi.fn(async () => {
      if (!member.allowed) throw new ContentError('forbidden')
    })
  }
  const newId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`
  const projects = repository<ProjectSnapshot>()
  const tags = repository<TagSnapshot>()
  return {
    member,
    access,
    projects,
    tags,
    project: new ProjectUseCases(projects, access, newId, () => now),
    tag: new TagUseCases(tags, access, newId, () => now)
  }
}

describe.each(['project', 'tag'] as const)('%s use cases', kind => {
  it('creates inside the caller organization with a trimmed name', async () => {
    const h = harness()
    const created = await h[kind].create(scope, { name: '  Kyoto Travel  ', color: '#56673A' })
    expect(created).toMatchObject({ name: 'Kyoto Travel', color: '#56673A', organizationId: 'org-1', userId: 'user-1' })
    expect(await h[kind].list(scope)).toEqual([created])
    expect(await h[kind].list({ ...scope, organizationId: 'org-2' })).toEqual([])
  })

  it('rejects a duplicate name in the same organization but allows it in another', async () => {
    const h = harness()
    await h[kind].create(scope, { name: 'Weekly' })
    expect(await reason(() => h[kind].create(scope, { name: 'Weekly' }))).toBe('conflict:duplicate_name')
    await expect(h[kind].create({ ...scope, organizationId: 'org-2' }, { name: 'Weekly' })).resolves.toBeDefined()
  })

  it('renames, and reports a rename onto an existing name as a conflict', async () => {
    const h = harness()
    const first = await h[kind].create(scope, { name: 'First' })
    await h[kind].create(scope, { name: 'Second' })
    expect(await h[kind].update(scope, first.id, { name: 'Renamed' })).toMatchObject({ id: first.id, name: 'Renamed' })
    expect(await reason(() => h[kind].update(scope, first.id, { name: 'Second' }))).toBe('conflict:duplicate_name')
  })

  it('treats another organization’s record as missing for update and delete', async () => {
    const h = harness()
    const created = await h[kind].create(scope, { name: 'Private' })
    const other = { ...scope, organizationId: 'org-2' }
    expect(await reason(() => h[kind].update(other, created.id, { name: 'Taken' }))).toBe('not_found:not_found')
    expect(await reason(() => h[kind].remove(other, created.id))).toBe('not_found:not_found')
    expect(await h[kind].list(scope)).toHaveLength(1)
  })

  it('deletes once and then reports the record as missing', async () => {
    const h = harness()
    const created = await h[kind].create(scope, { name: 'Temporary' })
    await expect(h[kind].remove(scope, created.id)).resolves.toEqual({ id: created.id })
    // The time goes along so the repository can stamp the assets that carried the name.
    expect(h[`${kind}s`].remove).toHaveBeenLastCalledWith(scope.organizationId, created.id, now)
    expect(await reason(() => h[kind].remove(scope, created.id))).toBe('not_found:not_found')
  })

  it('checks membership before touching storage on every operation', async () => {
    const h = harness()
    h.member.allowed = false
    const id = '00000000-0000-4000-8000-000000000099'
    for (const run of [
      () => h[kind].create(scope, { name: 'Nope' }),
      () => h[kind].list(scope),
      () => h[kind].update(scope, id, { name: 'Nope' }),
      () => h[kind].remove(scope, id)
    ]) {
      expect(await reason(run)).toBe('forbidden:forbidden')
    }
    const repo = kind === 'project' ? h.projects : h.tags
    for (const call of [repo.create, repo.list, repo.find, repo.update, repo.remove])
      expect(call).not.toHaveBeenCalled()
  })
})
