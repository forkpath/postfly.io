import type { ObjectStorage } from './object-storage'
import type { DocContentDao, DocSnapshotDao } from '@libs/mongo-dao'
import type { PrismaService } from '@libs/pg-dao'

import { describe, expect, it, vi } from 'vitest'

import { TRASH_RETENTION_DAYS } from '@libs/asset-contract'

import { TrashPurger } from './trash-purger'

// The purger only needs the client's shape; the real module opens a database connection on import.
vi.mock('@libs/pg-dao', () => ({ PrismaService: class {} }))
// Same for the document store: its module pulls in the database driver.
vi.mock('@libs/mongo-dao', () => ({ DocContentDao: class {}, DocSnapshotDao: class {} }))

const DAY_MS = 24 * 60 * 60 * 1000
const now = new Date('2027-01-31T00:00:00.000Z')

interface Row {
  id: string
  deletedAt: Date | null
  versions: Array<{ storageKey: string }>
}

/** An in-memory asset table that honours the two filters the purger relies on. */
function harness(rows: Row[], hooks: { beforeDelete?: () => void } = {}) {
  const matches = (row: Row, where: { id?: { in: string[] }; deletedAt?: { lt: Date } }) =>
    (!where.id || where.id.in.includes(row.id)) &&
    (!where.deletedAt || (row.deletedAt !== null && row.deletedAt < where.deletedAt.lt))
  const asset = {
    findMany: vi.fn(async ({ where, take }: { where: never; take?: number }) =>
      rows
        .filter(row => matches(row, where))
        .sort((a, b) => (a.deletedAt?.getTime() ?? 0) - (b.deletedAt?.getTime() ?? 0))
        .slice(0, take ?? rows.length)
        .map(row => ({ ...row }))
    ),
    deleteMany: vi.fn(async ({ where }: { where: never }) => {
      hooks.beforeDelete?.()
      const doomed = rows.filter(row => matches(row, where))
      for (const row of doomed) rows.splice(rows.indexOf(row), 1)
      return { count: doomed.length }
    })
  }
  const storage = { remove: vi.fn(async () => undefined) }
  const docContents = { removeMany: vi.fn(async () => 0) }
  const docSnapshots = { removeForDocs: vi.fn(async () => 0) }
  const purger = new TrashPurger(
    { asset } as unknown as PrismaService,
    storage as unknown as ObjectStorage,
    docContents as unknown as DocContentDao,
    docSnapshots as unknown as DocSnapshotDao
  )
  return { purger, rows, asset, storage, docContents, docSnapshots }
}

const trashed = (id: string, daysAgo: number): Row => ({
  id,
  deletedAt: new Date(now.getTime() - daysAgo * DAY_MS),
  versions: [{ storageKey: `org/o/asset/${id}/v1/file` }, { storageKey: `org/o/asset/${id}/v2/thumb` }]
})

describe('@m1.1 P-4.5 TrashPurger', () => {
  it('purges only what has been in the trash longer than the retention window, rows before objects', async () => {
    const h = harness([
      trashed('old', TRASH_RETENTION_DAYS + 1),
      trashed('edge', TRASH_RETENTION_DAYS),
      trashed('recent', 2),
      { id: 'live', deletedAt: null, versions: [{ storageKey: 'org/o/asset/live/v1/file' }] }
    ])

    expect(await h.purger.purge(now)).toBe(1)
    expect(h.rows.map(row => row.id)).toEqual(['edge', 'recent', 'live'])
    expect(h.storage.remove).toHaveBeenCalledWith(['org/o/asset/old/v1/file', 'org/o/asset/old/v2/thumb'])
    expect(h.asset.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(h.storage.remove.mock.invocationCallOrder[0])
    expect(h.docContents.removeMany).toHaveBeenCalledWith(['old'])
    expect(h.docSnapshots.removeForDocs).toHaveBeenCalledWith(['old'])

    // One millisecond later the asset trashed exactly 30 days ago is due as well.
    expect(await h.purger.purge(new Date(now.getTime() + 1))).toBe(1)
    expect(h.rows.map(row => row.id)).toEqual(['recent', 'live'])
  })

  it('keeps the files of an asset that was restored between the scan and the delete', async () => {
    const rows = [trashed('restored', 40), trashed('gone', 40)]
    const h = harness(rows, {
      beforeDelete: () => {
        rows[0].deletedAt = null
      }
    })

    expect(await h.purger.purge(now)).toBe(1)
    expect(h.rows.map(row => row.id)).toEqual(['restored'])
    expect(h.storage.remove).toHaveBeenCalledWith(['org/o/asset/gone/v1/file', 'org/o/asset/gone/v2/thumb'])
  })

  it('works through a large trash in batches and stops when nothing is due', async () => {
    const h = harness(Array.from({ length: 5 }, (_, index) => trashed(`a${index}`, 31 + index)))

    expect(await h.purger.purge(now, 2)).toBe(5)
    expect(h.rows).toEqual([])
    expect(h.asset.deleteMany).toHaveBeenCalledTimes(3)

    h.storage.remove.mockClear()
    expect(await h.purger.purge(now, 2)).toBe(0)
    expect(h.storage.remove).not.toHaveBeenCalled()
  })

  it('bounds one sweep so a huge backlog cannot hold the process', async () => {
    const h = harness(Array.from({ length: 6 }, (_, index) => trashed(`a${index}`, 40)))
    expect(await h.purger.purge(now, 2, 2)).toBe(4)
    expect(h.rows).toHaveLength(2)
  })
})
