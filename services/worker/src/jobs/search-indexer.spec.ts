import type { DocContentDao } from '@libs/mongo-dao'
import type { PrismaService } from '@libs/pg-dao'
import type { AssetSearchDocument, AssetSearchIndex } from '@libs/server-elasticsearch'

import { Logger } from '@nestjs/common'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  SEARCH_INDEX_BODY_LIMIT,
  SEARCH_INDEX_OVERLAP_MS,
  SEARCH_INDEX_REMOVAL_MARGIN_MS,
  SearchIndexer,
  toSearchDocument
} from './search-indexer'

// The indexer only needs the client's shape; the real module opens a database connection on import.
vi.mock('@libs/pg-dao', () => ({ PrismaService: class {} }))
// Same for the document store: its module pulls in the database driver.
vi.mock('@libs/mongo-dao', () => ({ DocContentDao: class {} }))

const now = new Date('2026-12-18T00:00:00.000Z')
const at = (secondsAgo: number) => new Date(now.getTime() - secondsAgo * 1000)

interface Row {
  id: string
  organizationId: string
  title: string
  updatedAt: Date
  project: { name: string } | null
  tags: Array<{ tag: { name: string } }>
  versions: Array<{ storageKey: string }>
  doc: { assetId: string } | null
}

const row = (id: string, updatedAt: Date, extra: Partial<Row> = {}): Row => ({
  id,
  organizationId: 'org-1',
  title: `Title ${id}`,
  updatedAt,
  project: null,
  tags: [],
  versions: [{ storageKey: `org/org-1/asset/${id}/v1/${id}.png` }],
  doc: null,
  ...extra
})

type Where = { OR: [{ updatedAt: { gt: Date } }, { updatedAt: Date; id: { gt: string } }] }

/** An in-memory asset table that honours the keyset the indexer pages with, and a recording index. */
function harness(rows: Row[], newest: Date | null = null, bodies: Record<string, string> = {}) {
  const texts = vi.fn(
    async (ids: string[]) => new Map(ids.flatMap(id => (id in bodies ? [[id, bodies[id]] as [string, string]] : [])))
  )
  const findMany = vi.fn(async ({ where, take }: { where: Where; take: number }) => {
    const [later, same] = where.OR
    return rows
      .filter(
        item =>
          item.updatedAt > later.updatedAt.gt ||
          (item.updatedAt.getTime() === same.updatedAt.getTime() && item.id > same.id.gt)
      )
      .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime() || a.id.localeCompare(b.id))
      .slice(0, take)
  })
  const written: AssetSearchDocument[] = []
  const index = {
    ensure: vi.fn(async () => undefined),
    newestUpdatedAt: vi.fn(async () => newest),
    upsert: vi.fn(async (documents: AssetSearchDocument[]) => {
      written.push(...documents)
    }),
    refresh: vi.fn(async () => undefined),
    removeNotSyncedSince: vi.fn(async () => 3),
    close: vi.fn(async () => undefined)
  }
  const indexer = new SearchIndexer(
    { asset: { findMany } } as unknown as PrismaService,
    { texts } as unknown as DocContentDao,
    index as unknown as AssetSearchIndex
  )
  return { indexer, index, findMany, written, texts }
}

describe('@m1.1 P-4.2 SearchIndexer', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.useRealTimers()
  })

  it('puts the title, file name, project name and tag names of an asset into one searchable document', () => {
    const document = toSearchDocument(
      row('a', at(5), {
        title: 'City skyline',
        project: { name: 'Travel 2026' },
        tags: [{ tag: { name: 'drone' } }, { tag: { name: '风景' } }],
        versions: [{ storageKey: 'org/org-1/asset/a/v1/IMG_1234.mov' }]
      }),
      now
    )
    expect(document).toEqual({
      id: 'a',
      organizationId: 'org-1',
      title: 'City skyline',
      text: ['City skyline', 'IMG_1234.mov', 'Travel 2026', 'drone', '风景'],
      updatedAt: at(5),
      syncedAt: now
    })
  })

  it('@m1.2 P-2.4 adds the body text of documents written in the editor, read once per page of rows', async () => {
    const h = harness(
      [
        row('doc-1', at(9), { doc: { assetId: 'doc-1' }, versions: [] }),
        row('picture', at(8)),
        row('doc-empty', at(7), { doc: { assetId: 'doc-empty' }, versions: [] })
      ],
      null,
      { 'doc-1': 'The lighthouse keeper wrote every night.' }
    )
    await h.indexer.sync(now)
    // Only editor documents are looked up; one without derived text keeps its names alone.
    expect(h.texts).toHaveBeenCalledExactlyOnceWith(['doc-1', 'doc-empty'])
    const text = Object.fromEntries(h.written.map(document => [document.id, document.text]))
    expect(text['doc-1']).toEqual(['Title doc-1', 'The lighthouse keeper wrote every night.'])
    expect(text['doc-empty']).toEqual(['Title doc-empty'])
    expect(text['picture']).toEqual(['Title picture', 'picture.png'])
  })

  it('@m1.2 leaves the end of a very long document out of the index', () => {
    const body = 'x'.repeat(SEARCH_INDEX_BODY_LIMIT + 10)
    const document = toSearchDocument(row('long', at(1), { doc: { assetId: 'long' }, versions: [] }), now, body)
    expect(document.text[1]).toHaveLength(SEARCH_INDEX_BODY_LIMIT)
  })

  it('writes only what changed since the newest change the index holds, minus the overlap', async () => {
    const overlapSeconds = SEARCH_INDEX_OVERLAP_MS / 1000
    const h = harness(
      [row('old', at(overlapSeconds + 120)), row('inside-overlap', at(overlapSeconds + 80)), row('new', at(1))],
      at(100)
    )
    expect(await h.indexer.sync(now)).toEqual({ indexed: 2, removed: 0 })
    expect(h.written.map(document => document.id)).toEqual(['inside-overlap', 'new'])
    expect(h.index.ensure).toHaveBeenCalledOnce()
    expect(h.index.removeNotSyncedSince).not.toHaveBeenCalled()
  })

  it('pages through rows that share a timestamp without skipping or repeating any', async () => {
    const rows = ['a', 'b', 'c', 'd', 'e'].map(id => row(id, at(10)))
    const h = harness(rows)
    expect(await h.indexer.sync(now, false, 2)).toEqual({ indexed: 5, removed: 0 })
    expect(h.written.map(document => document.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(h.findMany).toHaveBeenCalledTimes(3)
  })

  it('a full pass starts from the first row and then drops documents it did not write', async () => {
    const h = harness([row('ancient', new Date('2020-01-01T00:00:00Z')), row('new', at(1))], at(100))
    expect(await h.indexer.sync(now, true)).toEqual({ indexed: 2, removed: 3 })
    expect(h.index.newestUpdatedAt).not.toHaveBeenCalled()
    expect(h.index.refresh).toHaveBeenCalledOnce()
    expect(h.index.removeNotSyncedSince).toHaveBeenCalledWith(new Date(now.getTime() - SEARCH_INDEX_REMOVAL_MARGIN_MS))
  })

  it('writing the same rows twice leaves the same documents: indexing is idempotent', async () => {
    const h = harness([row('a', at(5)), row('b', at(4))])
    await h.indexer.sync(now)
    await h.indexer.sync(now)
    const byId = new Map(h.written.map(document => [document.id, document]))
    expect([...byId.keys()]).toEqual(['a', 'b'])
    expect(h.written.slice(0, 2)).toEqual(h.written.slice(2))
  })

  it('does nothing without a search index', async () => {
    const findMany = vi.fn()
    const indexer = new SearchIndexer({ asset: { findMany } } as unknown as PrismaService, {} as DocContentDao, null)
    expect(await indexer.sync(now, true)).toEqual({ indexed: 0, removed: 0 })
    indexer.onApplicationBootstrap()
    await indexer.onModuleDestroy()
    expect(findMany).not.toHaveBeenCalled()
  })

  it('the first tick and one a day are full passes; the others only follow changes', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
    const h = harness([row('a', at(5))])
    const sync = vi.spyOn(h.indexer, 'sync')
    await h.indexer.tick(now)
    await h.indexer.tick(new Date(now.getTime() + 3000))
    await h.indexer.tick(new Date(now.getTime() + 24 * 60 * 60 * 1000))
    expect(sync.mock.calls.map(call => call[1])).toEqual([true, false, true])
    expect(log).toHaveBeenCalledWith('Search index rebuilt: 1 asset(s) written, 3 stale document(s) removed')
  })

  it('logs a failure once, retries on the next tick, and repeats the full pass that failed', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
    const h = harness([row('a', at(5))])
    h.index.ensure.mockRejectedValueOnce(new Error('connect ECONNREFUSED')).mockRejectedValueOnce('still down')
    const sync = vi.spyOn(h.indexer, 'sync')
    await h.indexer.tick(now)
    await h.indexer.tick(now)
    await h.indexer.tick(now)
    expect(error).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith('Search indexing failed: connect ECONNREFUSED')
    expect(sync.mock.calls.map(call => call[1])).toEqual([true, true, true])
    expect(h.written.map(document => document.id)).toEqual(['a'])
  })

  it('skips a tick while the previous one is still running', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
    const h = harness([row('a', at(5))])
    let release = () => undefined as void
    h.index.ensure.mockImplementationOnce(() => new Promise<undefined>(resolve => (release = () => resolve(undefined))))
    const first = h.indexer.tick(now)
    await h.indexer.tick(now)
    expect(h.index.ensure).toHaveBeenCalledOnce()
    release()
    await first
  })

  it('polls on a timer only when scheduling is on, and closes the index on shutdown', async () => {
    vi.useFakeTimers({ now })
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
    vi.stubEnv('WORKER_SCHEDULER', 'false')
    const off = harness([])
    off.indexer.onApplicationBootstrap()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(off.index.ensure).not.toHaveBeenCalled()

    vi.stubEnv('WORKER_SCHEDULER', 'true')
    const on = harness([])
    on.indexer.onApplicationBootstrap()
    await vi.advanceTimersByTimeAsync(3000)
    expect(on.index.ensure).toHaveBeenCalledOnce()
    await on.indexer.onModuleDestroy()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(on.index.ensure).toHaveBeenCalledOnce()
    expect(on.index.close).toHaveBeenCalledOnce()
  })
})
