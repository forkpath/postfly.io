import type { DocRole } from '@libs/asset-contract'

/** What the page remembers about a document so it can be reopened without a connection. */
export interface DocMemory {
  title: string
  role: DocRole
}

const ROLES: readonly string[] = ['owner', 'editor', 'viewer']

const keyOf = (userId: string, docId: string) => `postfly:doc:${userId}:${docId}`

export function readDocMemory(storage: Pick<Storage, 'getItem'>, userId: string, docId: string): DocMemory | null {
  try {
    const parsed = JSON.parse(storage.getItem(keyOf(userId, docId)) ?? 'null') as Partial<DocMemory> | null
    if (!parsed || typeof parsed.title !== 'string' || !ROLES.includes(parsed.role as string)) return null
    return { title: parsed.title, role: parsed.role as DocRole }
  } catch {
    return null
  }
}

export function writeDocMemory(
  storage: Pick<Storage, 'setItem'>,
  userId: string,
  docId: string,
  memory: DocMemory
): void {
  try {
    storage.setItem(keyOf(userId, docId), JSON.stringify(memory))
  } catch {
    // Storage can be full or switched off; the document still works while connected.
  }
}

export function forgetDocMemory(storage: Pick<Storage, 'removeItem'>, userId: string, docId: string): void {
  try {
    storage.removeItem(keyOf(userId, docId))
  } catch {
    // Nothing to forget.
  }
}
