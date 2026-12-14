import { ContentError } from '~/domain/content/content.error'

export interface Cursor {
  createdAt: Date
  id: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Opaque keyset cursor over (createdAt DESC, id DESC). */
export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(`${cursor.createdAt.toISOString()}|${cursor.id}`, 'utf8').toString('base64url')
}

export function decodeCursor(value: string | undefined): Cursor | undefined {
  if (value === undefined) return undefined
  const [timestamp, id, ...rest] = Buffer.from(value, 'base64url').toString('utf8').split('|')
  const createdAt = new Date(timestamp ?? '')
  if (rest.length > 0 || !id || !UUID.test(id) || Number.isNaN(createdAt.getTime())) {
    throw new ContentError('invalid', 'invalid_cursor')
  }
  return { createdAt, id }
}

/** Rows strictly after the cursor in (createdAt DESC, id DESC) order. */
export function afterCursor(cursor: Cursor | undefined) {
  if (!cursor) return {}
  return {
    OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }]
  }
}

export function toPage<TRow extends Cursor, TItem>(rows: TRow[], limit: number, map: (row: TRow) => TItem) {
  const items = rows.slice(0, limit)
  const last = items[items.length - 1]
  return { items: items.map(map), nextCursor: rows.length > limit && last ? encodeCursor(last) : null }
}
