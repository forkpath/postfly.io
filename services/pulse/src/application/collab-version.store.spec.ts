import { describe, expect, it, vi } from 'vitest'

import { DOC_AUTO_SNAPSHOT_KEEP } from '@libs/asset-contract'
import { docJsonToState } from '@libs/doc-schema'

import { CollabVersionStoreService } from './collab-version.store'

const now = new Date('2027-01-20T08:00:00.000Z')
const target = { docId: 'doc-1', organizationId: 'org-1' }
const state = docJsonToState({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Three short words' }] }]
})

function setup(options: { exists?: boolean; stored?: { organizationId: string; state: Uint8Array } | null } = {}) {
  const versions = {
    create: vi.fn().mockResolvedValue(undefined),
    find: vi.fn().mockResolvedValue(options.stored ?? null),
    latest: vi.fn().mockResolvedValue(null),
    prune: vi.fn().mockResolvedValue(0)
  }
  const documents = {
    markSaved: vi.fn().mockResolvedValue(true),
    exists: vi.fn().mockResolvedValue(options.exists ?? true)
  }
  const store = new CollabVersionStoreService(
    versions,
    documents,
    () => now,
    () => 'version-1'
  )
  return { versions, documents, store }
}

describe('@m1.2 collab version store', () => {
  it('M1.2-A5 keeps a named version with its word count, author and time', async () => {
    const { store, versions } = setup()
    const saved = await store.save({ ...target, state, kind: 'manual', authorId: 'user-1', label: 'Draft' })
    expect(saved).toEqual({ id: 'version-1' })
    expect(versions.create).toHaveBeenCalledWith({
      ...target,
      id: 'version-1',
      state,
      kind: 'manual',
      authorId: 'user-1',
      label: 'Draft',
      wordCount: 3,
      createdAt: now
    })
    expect(versions.prune).not.toHaveBeenCalled()
  })

  it('caps the versions kept on the timer and leaves the others alone', async () => {
    const { store, versions } = setup()
    await store.save({ ...target, state, kind: 'auto', authorId: null, label: null })
    expect(versions.prune).toHaveBeenCalledExactlyOnceWith('doc-1', 'auto', DOC_AUTO_SNAPSHOT_KEEP)
    await store.save({ ...target, state, kind: 'rollback', authorId: 'user-1', label: null })
    expect(versions.prune).toHaveBeenCalledOnce()
  })

  it('keeps nothing for a document that no longer exists', async () => {
    const { store, versions, documents } = setup({ exists: false })
    await expect(store.save({ ...target, state, kind: 'manual', authorId: 'user-1', label: null })).rejects.toThrow(
      'no longer exists'
    )
    expect(documents.exists).toHaveBeenCalledWith(expect.objectContaining(target))
    expect(versions.create).not.toHaveBeenCalled()
  })

  it('M1.2-A11 reads a version only for the organization named in the session', async () => {
    const own = setup({ stored: { organizationId: 'org-1', state } })
    expect(await own.store.find({ ...target, id: 'version-1' })).toBe(state)
    expect(own.versions.find).toHaveBeenCalledWith('doc-1', 'version-1')

    const foreign = setup({ stored: { organizationId: 'org-2', state } })
    expect(await foreign.store.find({ ...target, id: 'version-1' })).toBeNull()
    expect(await setup().store.find({ ...target, id: 'missing' })).toBeNull()
  })

  it('reports when the newest version was kept, for this organization only', async () => {
    const { store, versions } = setup()
    expect(await store.latestAt(target)).toBeNull()
    versions.latest.mockResolvedValue({ id: 'version-1', organizationId: 'org-1', createdAt: now })
    expect(await store.latestAt(target)).toEqual(now)
    versions.latest.mockResolvedValue({ id: 'version-1', organizationId: 'org-2', createdAt: now })
    expect(await store.latestAt(target)).toBeNull()
  })

  it('uses the current time and a new id when none are given', async () => {
    const { versions, documents } = setup()
    const store = new CollabVersionStoreService(versions, documents)
    const { id } = await store.save({ ...target, state, kind: 'manual', authorId: null, label: null })
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect((versions.create.mock.calls[0]?.[0] as { createdAt: Date }).createdAt).toBeInstanceOf(Date)
  })
})
