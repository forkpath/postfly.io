import { describe, expect, it } from 'vitest'

import { forgetDocMemory, readDocMemory, writeDocMemory } from './doc-memory'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key)
  }
}
const broken = () => {
  throw new Error('storage is switched off')
}

describe('@m1.2 P-2.4 what the page remembers about a document', () => {
  it('M1.2-A3 keeps the title and role per person and per document', () => {
    const storage = memoryStorage()
    writeDocMemory(storage, 'user-1', 'doc-1', { title: 'Kyoto', role: 'editor' })
    expect(readDocMemory(storage, 'user-1', 'doc-1')).toEqual({ title: 'Kyoto', role: 'editor' })
    expect(readDocMemory(storage, 'user-2', 'doc-1')).toBeNull()
    expect(readDocMemory(storage, 'user-1', 'doc-2')).toBeNull()
  })

  it('forgets a document when access is gone', () => {
    const storage = memoryStorage()
    writeDocMemory(storage, 'user-1', 'doc-1', { title: 'Kyoto', role: 'viewer' })
    forgetDocMemory(storage, 'user-1', 'doc-1')
    expect(readDocMemory(storage, 'user-1', 'doc-1')).toBeNull()
  })

  it('treats damaged or unknown entries as nothing remembered', () => {
    const storage = memoryStorage()
    storage.values.set('postfly:doc:user-1:doc-1', '{not json')
    storage.values.set('postfly:doc:user-1:doc-2', JSON.stringify({ title: 'Kyoto', role: 'admin' }))
    storage.values.set('postfly:doc:user-1:doc-3', JSON.stringify({ role: 'editor' }))
    for (const id of ['doc-1', 'doc-2', 'doc-3']) expect(readDocMemory(storage, 'user-1', id)).toBeNull()
  })

  it('carries on when the browser refuses storage', () => {
    const storage = { getItem: broken, setItem: broken, removeItem: broken }
    expect(() => writeDocMemory(storage, 'user-1', 'doc-1', { title: 'Kyoto', role: 'owner' })).not.toThrow()
    expect(() => forgetDocMemory(storage, 'user-1', 'doc-1')).not.toThrow()
    expect(readDocMemory(storage, 'user-1', 'doc-1')).toBeNull()
  })
})
