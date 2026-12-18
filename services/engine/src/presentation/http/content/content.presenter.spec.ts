import type { ArgumentsHost } from '@nestjs/common'
import type { AssetSnapshot, AssetVersionSnapshot } from '~/domain/content/asset.entity'
import type { JobSnapshot } from '~/domain/content/job.entity'

import { describe, expect, it, vi } from 'vitest'

import {
  assetDetailSchema,
  jobSchema,
  listAssetsReqSchema,
  projectSchema,
  savedViewSchema,
  tagSchema,
  uploadStatusResSchema
} from '@libs/asset-contract'

import { ContentError } from '~/domain/content/content.error'
import { decodeCursor, encodeCursor, toPage } from '~/infrastructure/content/cursor'

import { ContentFilter } from './content.filter'
import {
  contentScope,
  presentAssetDetail,
  presentJob,
  presentProject,
  presentSavedView,
  presentTag,
  presentUploadStatus,
  toAssetFilter
} from './content.presenter'

const now = new Date('2026-12-15T08:00:00.000Z')
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tenant = { organizationId: 'org-1', userId: 'user-1' }

const asset: AssetSnapshot = {
  id: id(1),
  ...tenant,
  type: 'video',
  title: 'Coast at golden hour',
  projectId: null,
  source: 'upload',
  sourceUrl: null,
  sourceTitle: null,
  status: 'ready',
  mime: 'video/mp4',
  sizeBytes: 1024,
  durationMs: 48_000,
  width: 3840,
  height: 2160,
  tagIds: [id(7)],
  duplicateOfId: null,
  thumbnailKey: null,
  deletedAt: null,
  createdAt: now,
  updatedAt: now
}
const version: AssetVersionSnapshot = {
  id: id(2),
  assetId: id(1),
  ...tenant,
  kind: 'original',
  storageKey: `org/org-1/asset/${id(1)}/${id(2)}/clip.mp4`,
  mime: 'video/mp4',
  sizeBytes: 1024,
  params: {},
  createdByJobId: null,
  createdAt: now
}

describe('content presenters', () => {
  it('returns contract shapes without storage keys or tenant columns', () => {
    const detail = presentAssetDetail(asset, [version])
    expect(assetDetailSchema.parse(detail)).toEqual(detail)
    expect(detail.createdBy).toBe('user-1')
    expect(JSON.stringify(detail)).not.toMatch(/storageKey|organizationId|org\/org-1/)
  })

  it('@m1.1 C-2.5 shows the duplicate and a signed thumbnail URL, never the thumbnail key', () => {
    const shown = presentAssetDetail(
      {
        ...asset,
        duplicateOfId: id(9),
        thumbnailKey: `org/org-1/asset/${id(1)}/${id(3)}/thumbnail.webp`,
        thumbnailUrl: 'https://storage.test/thumbnail.webp?X-Amz-Signature=abc'
      },
      []
    )
    expect(assetDetailSchema.parse(shown)).toEqual(shown)
    expect(shown).toMatchObject({
      duplicateOfId: id(9),
      thumbnailUrl: 'https://storage.test/thumbnail.webp?X-Amz-Signature=abc'
    })
    expect(JSON.stringify(shown)).not.toMatch(/thumbnailKey|org\/org-1/)
    expect(presentAssetDetail(asset, []).thumbnailUrl).toBeNull()
  })

  it('presents jobs, projects, tags and upload status in their contract shapes', () => {
    const job: JobSnapshot = {
      id: id(3),
      ...tenant,
      type: 'media.extract-metadata',
      status: 'running',
      progress: 40,
      assetId: id(1),
      parentRunId: null,
      error: null,
      attempts: 1,
      createdAt: now,
      updatedAt: now,
      startedAt: now,
      finishedAt: null
    }
    const presented = presentJob(job)
    expect(jobSchema.parse(presented)).toEqual(presented)
    expect(presented).toMatchObject({ startedAt: now.toISOString(), finishedAt: null })
    expect(JSON.stringify(presented)).not.toMatch(/organizationId|userId/)

    const project = presentProject({
      id: id(4),
      ...tenant,
      name: 'Kyoto',
      color: null,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now
    })
    expect(projectSchema.parse(project)).toEqual(project)
    const tag = presentTag({ id: id(5), ...tenant, name: 'travel', color: '#56673A', createdAt: now })
    expect(tagSchema.parse(tag)).toEqual(tag)

    const status = presentUploadStatus({
      uploadId: id(6),
      assetId: id(1),
      partSize: 8 * 1024 * 1024,
      partCount: 2,
      expiresAt: now,
      uploadedParts: [{ partNumber: 1, etag: 'abc', sizeBytes: 8 * 1024 * 1024 }]
    })
    expect(uploadStatusResSchema.parse(status)).toEqual(status)
  })

  it('takes the user from the session and the organization from the path only', () => {
    expect(contentScope({ user: { id: 'user-1' } }, { organizationId: 'org-9' })).toEqual({
      userId: 'user-1',
      organizationId: 'org-9'
    })
  })
})

describe('@m1.1 library presenters', () => {
  it('marks a trashed asset and presents a saved view without tenant columns', () => {
    const trashed = presentAssetDetail({ ...asset, deletedAt: now }, [])
    expect(trashed.deletedAt).toBe(now.toISOString())

    const view = presentSavedView({
      id: id(9),
      ...tenant,
      name: 'Launch videos',
      filter: { types: ['video'], range: 'last7d' },
      sortOrder: 1,
      createdAt: now,
      updatedAt: now
    })
    expect(savedViewSchema.parse(view)).toEqual(view)
    expect(JSON.stringify(view)).not.toContain('org-1')
  })

  it('P-4.1 turns the query string into one filter: lists, "no project", dates and the M0 parameters', () => {
    const query = listAssetsReqSchema.parse({
      types: 'video,image',
      type: 'video',
      tagIds: `${id(7)},${id(8)}`,
      tagId: id(8),
      projectId: 'none',
      createdFrom: '2026-12-10T00:00:00.000Z',
      createdTo: '2026-12-17T00:00:00.000Z',
      q: ' coast ',
      trashed: 'true'
    })
    expect(toAssetFilter(query)).toEqual({
      types: ['video', 'image'],
      tagIds: [id(7), id(8)],
      projectId: null,
      createdFrom: new Date('2026-12-10T00:00:00.000Z'),
      createdTo: new Date('2026-12-17T00:00:00.000Z'),
      q: 'coast',
      trashed: true
    })
    expect(toAssetFilter({})).toEqual({ trashed: false })
    expect(toAssetFilter({ type: 'audio', projectId: id(3) })).toEqual({
      types: ['audio'],
      projectId: id(3),
      trashed: false
    })
  })
})

describe('content error filter', () => {
  it.each([
    ['invalid', 400],
    ['forbidden', 403],
    ['not_found', 404],
    ['conflict', 409]
  ] as const)('maps %s to HTTP %i with the shared error envelope', (code, status) => {
    const json = vi.fn()
    const response = { status: vi.fn(() => ({ json })) }
    const host = { switchToHttp: () => ({ getResponse: () => response }) } as unknown as ArgumentsHost
    new ContentFilter().catch(new ContentError(code), host)
    expect(response.status).toHaveBeenCalledWith(status)
    expect(json).toHaveBeenCalledWith({ code: status, msg: expect.any(String), data: null })
  })
})

describe('keyset cursor', () => {
  it('round-trips a position and pages only when more rows exist', () => {
    const rows = [1, 2, 3].map(n => ({ id: id(n), createdAt: new Date(now.getTime() - n * 1000) }))
    const page = toPage(rows, 2, row => row.id)
    expect(page.items).toEqual([id(1), id(2)])
    expect(decodeCursor(page.nextCursor ?? undefined)).toEqual(rows[1])
    expect(toPage(rows, 3, row => row.id).nextCursor).toBeNull()
    expect(decodeCursor(undefined)).toBeUndefined()
  })

  it('rejects a cursor that was tampered with instead of passing it to the query', () => {
    const forged = [
      'not-base64-of-anything-useful',
      Buffer.from(`${now.toISOString()}|not-a-uuid`).toString('base64url'),
      Buffer.from(`yesterday|${id(1)}`).toString('base64url'),
      Buffer.from(`${now.toISOString()}|${id(1)}|extra`).toString('base64url')
    ]
    for (const value of forged) expect(() => decodeCursor(value)).toThrow(ContentError)
    expect(encodeCursor({ id: id(1), createdAt: now })).not.toContain('|')
  })
})
