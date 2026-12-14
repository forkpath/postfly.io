import type { ContentScope } from './content-access'
import type { AssetSnapshot, AssetVersionSnapshot } from '~/domain/content/asset.entity'
import type { StoredPart } from '~/domain/content/content.ports'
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
  const state = { parts: [] as StoredPart[], objectSize: SIZE as number | null, member: true, references: true }
  const storage = {
    begin: vi.fn(async () => ({ storageUploadId: 'storage-upload-1' })),
    signPart: vi.fn(
      async (key: string, _upload: string, partNumber: number) => `https://storage.test/${key}?part=${partNumber}`
    ),
    listParts: vi.fn(async () => state.parts),
    complete: vi.fn(async () => undefined),
    abort: vi.fn(async () => undefined),
    stat: vi.fn(async () => (state.objectSize === null ? null : { sizeBytes: state.objectSize })),
    remove: vi.fn(async () => undefined)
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
    list: vi.fn(async () => ({ items: rows.map(row => row.asset), nextCursor: null })),
    update: vi.fn(async () => true),
    remove: vi.fn(async (): Promise<AssetVersionSnapshot[] | null> => rows.map(row => row.original)),
    ownsReferences: vi.fn(async () => state.references)
  }
  const events = { assetCreated: vi.fn(async () => undefined) }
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
  const assetUseCases = new AssetUseCases(assets, storage, access, () => now)
  return { uploads, assetUseCases, sessions, rows, state, storage, assets, events, access, logger }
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

describe('AssetUseCases', () => {
  it('deletes rows before objects and checks references on update', async () => {
    const h = harness()
    const view = await h.uploads.begin(scope, input)
    h.state.parts = storedParts
    await h.uploads.complete(scope, view.uploadId, bothParts, 'c')

    expect(await reason(() => h.assetUseCases.list(scope, {}, { limit: 0 }))).toBe('invalid:invalid_limit')
    expect((await h.assetUseCases.get(scope, view.assetId)).versions).toHaveLength(1)
    expect(await reason(() => h.assetUseCases.get(scope, 'missing'))).toBe('not_found:not_found')

    h.state.references = false
    expect(await reason(() => h.assetUseCases.update(scope, view.assetId, { projectId: 'p' }))).toBe(
      'invalid:unknown_project_or_tag'
    )
    h.state.references = true
    expect((await h.assetUseCases.update(scope, view.assetId, { title: 'Renamed' })).title).toBe('Renamed')

    await h.assetUseCases.remove(scope, view.assetId)
    expect(h.storage.remove).toHaveBeenCalledWith([h.rows[0].original.storageKey])
    expect(h.assets.remove.mock.invocationCallOrder[0]).toBeLessThan(h.storage.remove.mock.invocationCallOrder[0])
    h.assets.remove.mockResolvedValueOnce(null)
    expect(await reason(() => h.assetUseCases.remove(scope, 'missing'))).toBe('not_found:not_found')

    h.state.member = false
    expect(await reason(() => h.assetUseCases.list(scope, {}, { limit: 10 }))).toBe('forbidden:forbidden')
  })
})
