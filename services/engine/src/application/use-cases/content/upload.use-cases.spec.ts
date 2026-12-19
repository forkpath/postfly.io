import type { ContentScope } from './content-access'
import type { AssetSnapshot, AssetVersionSnapshot } from '~/domain/content/asset.entity'
import type { SignReadOptions, StoredPart, UsageRow } from '~/domain/content/content.ports'
import type { JobSnapshot } from '~/domain/content/job.entity'
import type { UploadSession } from '~/domain/content/upload-session'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { UPLOAD_DEFAULT_PART_SIZE } from '@libs/asset-contract'

import { ContentError } from '~/domain/content/content.error'

import { AssetUseCases } from './asset.use-cases'
import { UploadUseCases } from './upload.use-cases'

const now = new Date('2026-12-15T08:00:00.000Z')
const scope: ContentScope = { userId: 'user-1', organizationId: 'org-1' }
const SIZE = UPLOAD_DEFAULT_PART_SIZE + 100

async function reason(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    if (error instanceof ContentError) return `${error.code}:${error.reason}`
    throw error
  }
  throw new Error('Expected a ContentError')
}

function harness() {
  let counter = 0
  const sessions = new Map<string, UploadSession>()
  const rows: { asset: AssetSnapshot; original: AssetVersionSnapshot; job: JobSnapshot }[] = []
  const state = {
    parts: [] as StoredPart[],
    objectSize: SIZE as number | null,
    member: true,
    references: true,
    usage: [] as UsageRow[]
  }
  const storage = {
    begin: vi.fn(async () => ({ storageUploadId: 'storage-upload-1' })),
    signPart: vi.fn(
      async (key: string, _upload: string, partNumber: number) => `https://storage.test/${key}?part=${partNumber}`
    ),
    listParts: vi.fn(async () => state.parts),
    complete: vi.fn(async () => undefined),
    abort: vi.fn(async () => undefined),
    stat: vi.fn(async () => (state.objectSize === null ? null : { sizeBytes: state.objectSize })),
    remove: vi.fn(async () => undefined),
    signRead: vi.fn(
      async (key: string, options: SignReadOptions) =>
        `https://storage.test/${key}?at=${options.signedAt.toISOString()}&ttl=${options.expiresInSeconds}`
    )
  }
  const assets = {
    createUploaded: vi.fn(async (asset: AssetSnapshot, original: AssetVersionSnapshot, job: JobSnapshot) => {
      rows.push({ asset, original, job })
    }),
    find: vi.fn(async (organizationId: string, id: string) => {
      const row = rows.find(item => item.asset.id === id && item.asset.organizationId === organizationId)
      return row?.asset ?? null
    }),
    listVersions: vi.fn(async () => rows.map(row => row.original)),
    findVersion: vi.fn(async (_organizationId: string, assetId: string, versionId: string) => {
      const row = rows.find(item => item.asset.id === assetId && item.original.id === versionId)
      return row?.original ?? null
    }),
    list: vi.fn(async () => ({ items: rows.map(row => row.asset), nextCursor: null })),
    update: vi.fn(async () => true),
    move: vi.fn(async (_organizationId: string, ids: string[]) => ids),
    addTags: vi.fn(async (_organizationId: string, _userId: string, ids: string[]) => ids),
    removeTags: vi.fn(async (_organizationId: string, ids: string[]) => ids),
    trash: vi.fn(async (_organizationId: string, ids: string[]) =>
      ids.filter(id => rows.some(row => row.asset.id === id))
    ),
    restore: vi.fn(async (_organizationId: string, ids: string[]) =>
      ids.filter(id => rows.some(row => row.asset.id === id))
    ),
    purge: vi.fn(async (_organizationId: string, ids: string[]) => {
      const found = rows.filter(row => ids.includes(row.asset.id))
      return { ids: found.map(row => row.asset.id), versions: found.map(row => row.original) }
    }),
    ownsReferences: vi.fn(async () => state.references),
    usage: vi.fn(async (): Promise<UsageRow[]> => state.usage)
  }
  const events = { assetCreated: vi.fn(async () => undefined), jobQueued: vi.fn(async () => undefined) }
  const access = {
    authorize: vi.fn(async () => {
      if (!state.member) throw new ContentError('forbidden')
    })
  }
  const logger = { warn: vi.fn() }
  const store = {
    save: vi.fn(async (session: UploadSession) => {
      sessions.set(session.id, session)
    }),
    find: vi.fn(async (id: string) => sessions.get(id) ?? null)
  }
  const newId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`
  const uploads = new UploadUseCases(store, storage, assets, events, access, newId, () => now, logger)
  const search = { matchingIds: vi.fn(async (): Promise<string[] | null> => null) }
  const docText = { removeAll: vi.fn(async () => undefined) }
  const assetUseCases = new AssetUseCases(assets, storage, access, () => now, search, docText)
  return { uploads, assetUseCases, sessions, rows, state, storage, assets, events, access, logger, search, docText }
}

const input = { filename: '../Launch teaser.mp4', mime: 'video/mp4', sizeBytes: SIZE, source: 'upload' as const }
const bothParts = [
  { partNumber: 1, etag: 'etag-1' },
  { partNumber: 2, etag: 'etag-2' }
]
const storedParts: StoredPart[] = [
  { partNumber: 1, etag: 'etag-1', sizeBytes: UPLOAD_DEFAULT_PART_SIZE },
  { partNumber: 2, etag: 'etag-2', sizeBytes: 100 }
]

describe('UploadUseCases', () => {
  let h: ReturnType<typeof harness>
  beforeEach(() => {
    h = harness()
  })

  it('reserves ids and a storage upload without writing any row', async () => {
    const view = await h.uploads.begin(scope, input)
    expect(view).toMatchObject({ partSize: UPLOAD_DEFAULT_PART_SIZE, partCount: 2 })
    expect(view.expiresAt.getTime() - now.getTime()).toBe(24 * 60 * 60 * 1000)
    const session = h.sessions.get(view.uploadId)
    expect(session).toMatchObject({
      organizationId: 'org-1',
      userId: 'user-1',
      title: 'Launch teaser',
      completed: null
    })
    expect(session?.storageKey).toBe(`org/org-1/asset/${view.assetId}/${session?.versionId}/Launch teaser.mp4`)
    expect(h.storage.begin).toHaveBeenCalledWith(session?.storageKey, 'video/mp4')
    expect(h.assets.createUploaded).not.toHaveBeenCalled()
  })

  it('C-2.3 plans the whole file as one part when the client asks for a single part', async () => {
    const view = await h.uploads.begin(scope, { ...input, singlePart: true })

    expect(view).toMatchObject({ partSize: input.sizeBytes, partCount: 1 })
    expect(await reason(() => h.uploads.signParts(scope, view.uploadId, [2]))).toBe('invalid:invalid_parts')
    expect(await h.uploads.signParts(scope, view.uploadId, [1])).toHaveLength(1)
  })

  it('rejects what it cannot store before touching storage', async () => {
    expect(await reason(() => h.uploads.begin(scope, { ...input, mime: 'application/zip' }))).toBe(
      'invalid:unsupported_media_type'
    )
    expect(await reason(() => h.uploads.begin(scope, { ...input, sizeBytes: 0 }))).toBe('invalid:invalid_size')
    h.state.references = false
    expect(await reason(() => h.uploads.begin(scope, { ...input, projectId: 'p' }))).toBe(
      'invalid:unknown_project_or_tag'
    )
    h.state.member = false
    expect(await reason(() => h.uploads.begin(scope, input))).toBe('forbidden:forbidden')
    expect(h.storage.begin).not.toHaveBeenCalled()
  })

  it('signs only parts that belong to the plan, and resumes from what storage holds', async () => {
    const view = await h.uploads.begin(scope, input)
    const signed = await h.uploads.signParts(scope, view.uploadId, [2, 1, 2])
    expect(signed.map(part => part.partNumber)).toEqual([2, 1])
    expect(await reason(() => h.uploads.signParts(scope, view.uploadId, [3]))).toBe('invalid:invalid_parts')
    expect(await reason(() => h.uploads.signParts(scope, view.uploadId, []))).toBe('invalid:invalid_parts')
    h.state.parts = [storedParts[0]]
    expect((await h.uploads.status(scope, view.uploadId)).uploadedParts).toEqual([storedParts[0]])
  })

  it("hides another member's or organization's upload as missing", async () => {
    const view = await h.uploads.begin(scope, input)
    for (const other of [
      { userId: 'user-2', organizationId: 'org-1' },
      { userId: 'user-1', organizationId: 'org-2' }
    ]) {
      expect(await reason(() => h.uploads.status(other, view.uploadId))).toBe('not_found:not_found')
      expect(await reason(() => h.uploads.complete(other, view.uploadId, bothParts, 'c'))).toBe('not_found:not_found')
    }
    expect(await reason(() => h.uploads.status(scope, 'missing'))).toBe('not_found:not_found')
  })

  it('refuses to complete until every part is stored with the claimed etag and size', async () => {
    const view = await h.uploads.begin(scope, input)
    h.state.parts = [storedParts[0]]
    expect(await reason(() => h.uploads.complete(scope, view.uploadId, bothParts, 'c'))).toBe(
      'conflict:upload_incomplete'
    )
    h.state.parts = [storedParts[0], { ...storedParts[1], etag: 'tampered' }]
    expect(await reason(() => h.uploads.complete(scope, view.uploadId, bothParts, 'c'))).toBe(
      'conflict:upload_incomplete'
    )
    h.state.parts = [storedParts[0], { ...storedParts[1], sizeBytes: 99 }]
    expect(await reason(() => h.uploads.complete(scope, view.uploadId, bothParts, 'c'))).toBe(
      'conflict:upload_size_mismatch'
    )
    h.state.parts = storedParts
    h.state.objectSize = 5
    expect(await reason(() => h.uploads.complete(scope, view.uploadId, bothParts, 'c'))).toBe(
      'conflict:upload_size_mismatch'
    )
    expect(h.assets.createUploaded).not.toHaveBeenCalled()
    expect(h.events.assetCreated).not.toHaveBeenCalled()
  })

  it('creates the asset, its original version and a queued job, then announces asset.created once', async () => {
    const view = await h.uploads.begin(scope, input)
    h.state.parts = storedParts
    const done = await h.uploads.complete(scope, view.uploadId, [bothParts[1], bothParts[0]], 'corr-1')
    expect(h.storage.complete).toHaveBeenCalledWith(expect.any(String), 'storage-upload-1', bothParts)
    expect(h.rows).toHaveLength(1)
    const [{ asset, original, job }] = h.rows
    expect(asset).toMatchObject({ id: view.assetId, type: 'video', status: 'processing', title: 'Launch teaser' })
    expect(original).toMatchObject({ assetId: view.assetId, kind: 'original', sizeBytes: SIZE })
    expect(job).toMatchObject({ type: 'media.extract-metadata', status: 'queued', assetId: view.assetId })
    expect(done).toEqual({ asset, jobId: job.id })
    expect(h.events.assetCreated).toHaveBeenCalledWith(
      { userId: 'user-1', organizationId: 'org-1', correlationId: 'corr-1' },
      { assetId: asset.id, versionId: original.id, jobId: job.id, type: 'video', source: 'upload', projectId: null }
    )

    // A retried completion returns the same asset and never creates or announces twice.
    expect(await h.uploads.complete(scope, view.uploadId, bothParts, 'corr-2')).toEqual(done)
    expect(h.rows).toHaveLength(1)
    expect(h.events.assetCreated).toHaveBeenCalledTimes(1)
    expect(await reason(() => h.uploads.signParts(scope, view.uploadId, [1]))).toBe('conflict:upload_completed')
  })

  it('keeps the asset when the event cannot be published', async () => {
    const view = await h.uploads.begin(scope, input)
    h.state.parts = storedParts
    h.events.assetCreated.mockRejectedValueOnce(new Error('broker down'))
    const done = await h.uploads.complete(scope, view.uploadId, bothParts, 'c')
    expect(done.asset.id).toBe(view.assetId)
    expect(h.rows).toHaveLength(1)
    expect(h.logger.warn).toHaveBeenCalledWith(expect.stringContaining('broker down'))
  })

  it('fails the completion when a referenced project disappeared mid-upload', async () => {
    const view = await h.uploads.begin(scope, input)
    h.state.parts = storedParts
    h.state.references = false
    expect(await reason(() => h.uploads.complete(scope, view.uploadId, bothParts, 'c'))).toBe(
      'conflict:unknown_project_or_tag'
    )
    expect(h.rows).toHaveLength(0)
  })
})

describe('@m1.1 AssetUseCases', () => {
  async function uploaded() {
    const h = harness()
    const view = await h.uploads.begin(scope, input)
    h.state.parts = storedParts
    await h.uploads.complete(scope, view.uploadId, bothParts, 'c')
    return { h, id: view.assetId }
  }

  it('reads, checks references on update and rejects bad pages and ranges', async () => {
    const { h, id } = await uploaded()

    expect(await reason(() => h.assetUseCases.list(scope, {}, { limit: 0 }))).toBe('invalid:invalid_limit')
    const day = new Date('2026-12-15T00:00:00.000Z')
    expect(await reason(() => h.assetUseCases.list(scope, { createdFrom: day, createdTo: day }, { limit: 10 }))).toBe(
      'invalid:invalid_range'
    )
    expect((await h.assetUseCases.get(scope, id)).versions).toHaveLength(1)
    expect(await reason(() => h.assetUseCases.get(scope, 'missing'))).toBe('not_found:not_found')

    h.state.references = false
    expect(await reason(() => h.assetUseCases.update(scope, id, { projectId: 'p' }))).toBe(
      'invalid:unknown_project_or_tag'
    )
    h.state.references = true
    expect((await h.assetUseCases.update(scope, id, { title: 'Renamed' })).title).toBe('Renamed')

    h.state.member = false
    expect(await reason(() => h.assetUseCases.list(scope, {}, { limit: 10 }))).toBe('forbidden:forbidden')
  })

  it('P-4.2 adds what the search index matched to a text query, and does without it when it cannot answer', async () => {
    const h = harness()
    await h.assetUseCases.list(scope, { types: ['video'] }, { limit: 10 })
    expect(h.search.matchingIds).not.toHaveBeenCalled()

    h.search.matchingIds.mockResolvedValueOnce(['asset-7', 'asset-9'])
    await h.assetUseCases.list(scope, { q: 'launch' }, { limit: 10 })
    expect(h.search.matchingIds).toHaveBeenCalledWith(scope.organizationId, 'launch')
    expect(h.assets.list).toHaveBeenLastCalledWith(
      scope.organizationId,
      { q: 'launch', searchIds: ['asset-7', 'asset-9'] },
      { limit: 10 }
    )

    await h.assetUseCases.list(scope, { q: 'launch' }, { limit: 10 })
    expect(h.assets.list).toHaveBeenLastCalledWith(scope.organizationId, { q: 'launch' }, { limit: 10 })

    h.state.member = false
    h.search.matchingIds.mockClear()
    expect(await reason(() => h.assetUseCases.list(scope, { q: 'launch' }, { limit: 10 }))).toBe('forbidden:forbidden')
    expect(h.search.matchingIds).not.toHaveBeenCalled()
  })

  it('C-2.5 signs thumbnails per hour window and downloads for 15 minutes, both only for members', async () => {
    const { h, id } = await uploaded()
    const row = h.rows[0]
    expect((await h.assetUseCases.get(scope, id)).asset.thumbnailUrl).toBeNull()
    expect(h.storage.signRead).not.toHaveBeenCalled()

    row.asset = { ...row.asset, thumbnailKey: 'org/org-1/asset/a/v/thumbnail.webp' }
    const windowStart = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000)
    const listed = await h.assetUseCases.list(scope, {}, { limit: 10 })
    expect(listed.items[0].thumbnailUrl).toBe(
      `https://storage.test/org/org-1/asset/a/v/thumbnail.webp?at=${windowStart.toISOString()}&ttl=7200`
    )

    const download = await h.assetUseCases.download(scope, id, row.original.id, 'attachment')
    expect(download.expiresAt.getTime() - now.getTime()).toBe(15 * 60 * 1000)
    expect(h.storage.signRead).toHaveBeenLastCalledWith(row.original.storageKey, {
      signedAt: now,
      expiresInSeconds: 900,
      download: { filename: 'Launch teaser.mp4', disposition: 'attachment' }
    })
    expect(await reason(() => h.assetUseCases.download(scope, id, 'other-version', 'inline'))).toBe(
      'not_found:not_found'
    )

    h.state.member = false
    expect(await reason(() => h.assetUseCases.download(scope, id, row.original.id, 'inline'))).toBe(
      'forbidden:forbidden'
    )
  })

  it('P-4.5 deleting moves to the trash and keeps the file; only a purge removes rows, then objects', async () => {
    const { h, id } = await uploaded()

    expect(await h.assetUseCases.remove(scope, id)).toEqual({ id })
    expect(h.assets.trash).toHaveBeenCalledWith(scope.organizationId, [id], now)
    expect(h.storage.remove).not.toHaveBeenCalled()
    expect(await reason(() => h.assetUseCases.remove(scope, 'missing'))).toBe('not_found:not_found')

    expect((await h.assetUseCases.restore(scope, id)).id).toBe(id)
    expect(await reason(() => h.assetUseCases.restore(scope, 'missing'))).toBe('not_found:not_found')

    expect(await h.assetUseCases.purge(scope, id)).toEqual({ id })
    expect(h.storage.remove).toHaveBeenCalledWith([h.rows[0].original.storageKey])
    expect(h.assets.purge.mock.invocationCallOrder[0]).toBeLessThan(h.storage.remove.mock.invocationCallOrder[0])
    expect(h.docText.removeAll).toHaveBeenCalledWith([id])
    expect(await reason(() => h.assetUseCases.purge(scope, 'missing'))).toBe('not_found:not_found')
  })

  it('P-7.1 adds up what is kept per type, lists every type, and counts the trash in storage only', async () => {
    const { assetUseCases, state, assets } = harness()
    state.usage = [
      { type: 'video', count: 2, trashed: 1, bytes: 5000 },
      { type: 'image', count: 3, trashed: 0, bytes: 700 },
      // Everything of this type is in the trash: no assets to show, but the files still take room.
      { type: 'audio', count: 0, trashed: 4, bytes: 90 }
    ]
    expect(await assetUseCases.usage(scope)).toEqual({
      assetCount: 5,
      trashedCount: 5,
      storageBytes: 5790,
      byType: [
        { type: 'image', count: 3, bytes: 700 },
        { type: 'video', count: 2, bytes: 5000 },
        { type: 'audio', count: 0, bytes: 90 },
        { type: 'doc', count: 0, bytes: 0 }
      ]
    })
    expect(assets.usage).toHaveBeenCalledWith(scope.organizationId)

    state.member = false
    await expect(assetUseCases.usage(scope)).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('refuses to edit an asset that sits in the trash', async () => {
    const { h, id } = await uploaded()
    h.rows[0].asset = { ...h.rows[0].asset, deletedAt: now }
    expect(await reason(() => h.assetUseCases.update(scope, id, { title: 'Late' }))).toBe('conflict:asset_in_trash')
  })

  it('P-4.3 applies one batch action to de-duplicated ids and validates what it references', async () => {
    const { h, id } = await uploaded()
    const other = '00000000-0000-4000-8000-00000000ffff'

    expect(await reason(() => h.assetUseCases.batch(scope, [], { type: 'trash' }))).toBe('invalid:invalid_batch')
    const tooMany = Array.from({ length: 201 }, (_, index) => `id-${index}`)
    expect(await reason(() => h.assetUseCases.batch(scope, tooMany, { type: 'trash' }))).toBe('invalid:invalid_batch')

    expect(await h.assetUseCases.batch(scope, [id, id, other], { type: 'move', projectId: 'p' })).toEqual([id, other])
    expect(h.assets.move).toHaveBeenCalledWith(scope.organizationId, [id, other], 'p', now)
    await h.assetUseCases.batch(scope, [id], { type: 'addTags', tagIds: ['t', 't', 'u'] })
    expect(h.assets.addTags).toHaveBeenCalledWith(scope.organizationId, scope.userId, [id], ['t', 'u'], now)
    await h.assetUseCases.batch(scope, [id], { type: 'removeTags', tagIds: ['t'] })
    expect(h.assets.removeTags).toHaveBeenCalledWith(scope.organizationId, [id], ['t'], now)

    h.state.references = false
    expect(await reason(() => h.assetUseCases.batch(scope, [id], { type: 'move', projectId: 'p' }))).toBe(
      'invalid:unknown_project_or_tag'
    )
    expect(await reason(() => h.assetUseCases.batch(scope, [id], { type: 'addTags', tagIds: ['t'] }))).toBe(
      'invalid:unknown_project_or_tag'
    )
    h.state.references = true

    // Unknown ids are skipped: the answer lists what the action applied to.
    expect(await h.assetUseCases.batch(scope, [id, other], { type: 'trash' })).toEqual([id])
    expect(await h.assetUseCases.batch(scope, [id, other], { type: 'restore' })).toEqual([id])
    expect(await h.assetUseCases.batch(scope, [id, other], { type: 'purge' })).toEqual([id])
    expect(h.storage.remove).toHaveBeenLastCalledWith([h.rows[0].original.storageKey])

    h.state.member = false
    expect(await reason(() => h.assetUseCases.batch(scope, [id], { type: 'trash' }))).toBe('forbidden:forbidden')
  })
})
