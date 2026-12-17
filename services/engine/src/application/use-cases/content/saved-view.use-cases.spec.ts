import type { ContentScope } from './content-access'
import type { SavedViewSnapshot } from '~/domain/content/saved-view.entity'

import { describe, expect, it, vi } from 'vitest'

import { NO_PROJECT, SAVED_VIEW_MAX_PER_USER } from '@libs/asset-contract'

import { ContentError } from '~/domain/content/content.error'

import { SavedViewUseCases } from './saved-view.use-cases'

const now = new Date('2026-12-17T08:00:00.000Z')
const scope: ContentScope = { userId: 'user-1', organizationId: 'org-1' }
const colleague: ContentScope = { userId: 'user-2', organizationId: 'org-1' }
const elsewhere: ContentScope = { userId: 'user-1', organizationId: 'org-2' }
const PROJECT = '00000000-0000-4000-8000-0000000000a1'
const TAG = '00000000-0000-4000-8000-0000000000b1'

async function reason(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    if (error instanceof ContentError) return `${error.code}:${error.reason}`
    throw error
  }
  throw new Error('Expected a ContentError')
}

/** In-memory views with the database's rules: one name per owner, a cap per owner, owner-scoped lookups. */
function harness() {
  let counter = 0
  const rows: SavedViewSnapshot[] = []
  const state = { member: true, references: true }
  const owned = (organizationId: string, userId: string) =>
    rows.filter(row => row.organizationId === organizationId && row.userId === userId)
  const clash = (candidate: SavedViewSnapshot) =>
    owned(candidate.organizationId, candidate.userId).some(
      row => row.id !== candidate.id && row.name === candidate.name
    )
  const views = {
    create: vi.fn(async (view: SavedViewSnapshot, limit: number) => {
      if (owned(view.organizationId, view.userId).length >= limit) return 'limit' as const
      if (clash(view)) return 'duplicate' as const
      const stored = { ...view, sortOrder: owned(view.organizationId, view.userId).length }
      rows.push(stored)
      return stored
    }),
    find: vi.fn(
      async (organizationId: string, userId: string, id: string) =>
        owned(organizationId, userId).find(row => row.id === id) ?? null
    ),
    list: vi.fn(async (organizationId: string, userId: string) => owned(organizationId, userId)),
    update: vi.fn(async (view: SavedViewSnapshot) => {
      const index = rows.findIndex(row => row.id === view.id)
      if (index < 0) return 'missing' as const
      if (clash(view)) return 'duplicate' as const
      rows[index] = view
      return 'updated' as const
    }),
    remove: vi.fn(async (organizationId: string, userId: string, id: string) => {
      const index = rows.findIndex(
        row => row.id === id && row.organizationId === organizationId && row.userId === userId
      )
      if (index < 0) return false
      rows.splice(index, 1)
      return true
    })
  }
  const assets = { ownsReferences: vi.fn(async () => state.references) }
  const access = {
    authorize: vi.fn(async () => {
      if (!state.member) throw new ContentError('forbidden')
    })
  }
  const newId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`
  return { useCases: new SavedViewUseCases(views, assets, access, newId, () => now), rows, state, assets }
}

describe('@m1.1 P-4.1 SavedViewUseCases', () => {
  it('saves a filter under a trimmed name and de-duplicates its lists', async () => {
    const h = harness()
    const view = await h.useCases.create(scope, {
      name: '  Launch   videos ',
      filter: { types: ['video', 'video'], projectId: PROJECT, tagIds: [TAG, TAG], range: 'last7d' }
    })
    expect(view).toMatchObject({
      ...scope,
      name: 'Launch videos',
      filter: { types: ['video'], projectId: PROJECT, tagIds: [TAG], range: 'last7d' },
      createdAt: now
    })
    expect(h.assets.ownsReferences).toHaveBeenCalledWith('org-1', PROJECT, [TAG])
  })

  it('rejects a filter that narrows nothing, names its window twice or runs backwards', async () => {
    const h = harness()
    const create = (filter: Parameters<typeof h.useCases.create>[1]['filter']) => () =>
      h.useCases.create(scope, { name: 'View', filter })
    expect(await reason(create({}))).toBe('invalid:empty_filter')
    expect(await reason(create({ range: 'today', createdFrom: '2026-12-01T00:00:00.000Z' }))).toBe(
      'invalid:ambiguous_range'
    )
    expect(
      await reason(create({ createdFrom: '2026-12-02T00:00:00.000Z', createdTo: '2026-12-01T00:00:00.000Z' }))
    ).toBe('invalid:invalid_range')
    expect(await reason(() => h.useCases.create(scope, { name: '   ', filter: { q: 'x' } }))).toBe(
      'invalid:invalid_name'
    )
  })

  it('only points at projects and tags of its own organization; "no project" needs no lookup', async () => {
    const h = harness()
    h.state.references = false
    expect(await reason(() => h.useCases.create(scope, { name: 'A', filter: { projectId: PROJECT } }))).toBe(
      'invalid:unknown_project_or_tag'
    )
    h.state.references = true
    await h.useCases.create(scope, { name: 'Loose', filter: { projectId: NO_PROJECT } })
    expect(h.assets.ownsReferences).toHaveBeenLastCalledWith('org-1', null, [])
  })

  it('keeps names unique per owner and caps how many one user holds', async () => {
    const h = harness()
    await h.useCases.create(scope, { name: 'Mine', filter: { q: 'a' } })
    expect(await reason(() => h.useCases.create(scope, { name: ' Mine ', filter: { q: 'b' } }))).toBe(
      'conflict:duplicate_name'
    )
    // The same name is free for a colleague and in another organization.
    await h.useCases.create(colleague, { name: 'Mine', filter: { q: 'a' } })
    await h.useCases.create(elsewhere, { name: 'Mine', filter: { q: 'a' } })

    for (let index = 1; index < SAVED_VIEW_MAX_PER_USER; index += 1) {
      await h.useCases.create(scope, { name: `View ${index}`, filter: { q: 'a' } })
    }
    expect(await reason(() => h.useCases.create(scope, { name: 'One too many', filter: { q: 'a' } }))).toBe(
      'conflict:saved_view_limit'
    )
  })

  it("hides a colleague's and another organization's views for list, update and delete", async () => {
    const h = harness()
    const mine = await h.useCases.create(scope, { name: 'Mine', filter: { q: 'a' } })
    const theirs = await h.useCases.create(colleague, { name: 'Theirs', filter: { q: 'a' } })

    expect((await h.useCases.list(scope)).map(view => view.id)).toEqual([mine.id])
    expect(await h.useCases.list(elsewhere)).toEqual([])
    expect(await reason(() => h.useCases.update(scope, theirs.id, { name: 'Taken' }))).toBe('not_found:not_found')
    expect(await reason(() => h.useCases.remove(scope, theirs.id))).toBe('not_found:not_found')
    expect(await reason(() => h.useCases.update(elsewhere, mine.id, { name: 'Taken' }))).toBe('not_found:not_found')
    expect(h.rows).toHaveLength(2)
  })

  it('renames, re-filters and reorders; a rename onto an existing name is a conflict', async () => {
    const h = harness()
    const first = await h.useCases.create(scope, { name: 'First', filter: { q: 'a' } })
    expect((await h.useCases.create(scope, { name: 'Second', filter: { q: 'a' } })).sortOrder).toBe(1)

    const next = await h.useCases.update(scope, first.id, {
      name: 'Images this month',
      filter: { types: ['image'], range: 'last30d' },
      sortOrder: 3
    })
    expect(next).toMatchObject({
      name: 'Images this month',
      filter: { types: ['image'], range: 'last30d' },
      sortOrder: 3
    })
    expect(await reason(() => h.useCases.update(scope, first.id, { name: 'Second' }))).toBe('conflict:duplicate_name')
    expect(await reason(() => h.useCases.update(scope, first.id, {}))).toBe('invalid:no_changes')
    expect(await reason(() => h.useCases.update(scope, first.id, { filter: {} }))).toBe('invalid:empty_filter')

    expect(await h.useCases.remove(scope, first.id)).toEqual({ id: first.id })
    expect(await reason(() => h.useCases.remove(scope, first.id))).toBe('not_found:not_found')
  })

  it('checks membership before every operation', async () => {
    const h = harness()
    h.state.member = false
    expect(await reason(() => h.useCases.list(scope))).toBe('forbidden:forbidden')
    expect(await reason(() => h.useCases.create(scope, { name: 'A', filter: { q: 'a' } }))).toBe('forbidden:forbidden')
    expect(await reason(() => h.useCases.update(scope, 'x', { name: 'A' }))).toBe('forbidden:forbidden')
    expect(await reason(() => h.useCases.remove(scope, 'x'))).toBe('forbidden:forbidden')
    expect(h.rows).toEqual([])
  })
})
