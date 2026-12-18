import { describe, expect, it, vi } from 'vitest'

import { CollabContentStoreService } from './collab-content.store'

const now = new Date('2027-01-20T08:00:00.000Z')
const target = { docId: 'doc-1', organizationId: 'org-1' }

function setup(stored: { organizationId: string; state: Uint8Array } | null, exists = true) {
  const contents = { load: vi.fn().mockResolvedValue(stored), store: vi.fn().mockResolvedValue(1) }
  const documents = { markSaved: vi.fn().mockResolvedValue(exists), exists: vi.fn().mockResolvedValue(exists) }
  return { contents, documents, store: new CollabContentStoreService(contents, documents, () => now) }
}

describe('@m1.2 collab content store', () => {
  it('P-2.4 loads the stored text of the organization named in the session', async () => {
    const state = new Uint8Array([1, 2, 3])
    expect(await setup({ organizationId: 'org-1', state }).store.load(target)).toBe(state)
    expect(await setup(null).store.load(target)).toBeNull()
  })

  it('P-2.4 M1.2-A11 refuses text stored for another organization', async () => {
    const { store } = setup({ organizationId: 'org-2', state: new Uint8Array([1]) })
    await expect(store.load(target)).rejects.toThrow('another organization')
  })

  it('P-2.4 saves the text and records when', async () => {
    const { store, contents, documents } = setup(null)
    const state = new Uint8Array([4, 5])
    await store.save({ ...target, state })
    expect(documents.markSaved).toHaveBeenCalledWith({ ...target, at: now })
    expect(contents.store).toHaveBeenCalledWith({ ...target, state, now })
  })

  it('P-2.4 writes nothing for a document that no longer exists', async () => {
    const { store, contents } = setup(null, false)
    await store.save({ ...target, state: new Uint8Array([4]) })
    expect(contents.store).not.toHaveBeenCalled()
  })

  it('P-2.4 uses the current time when none is given', async () => {
    const contents = { load: vi.fn(), store: vi.fn().mockResolvedValue(1) }
    const documents = { markSaved: vi.fn().mockResolvedValue(true), exists: vi.fn().mockResolvedValue(true) }
    const before = Date.now()
    await new CollabContentStoreService(contents, documents).save({ ...target, state: new Uint8Array() })
    expect(documents.markSaved.mock.calls[0]?.[0].at.getTime()).toBeGreaterThanOrEqual(before)
  })
})
