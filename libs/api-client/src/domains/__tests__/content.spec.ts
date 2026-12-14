import type { ApiClient } from '../../lib/client'

import { describe, expect, it, vi } from 'vitest'

import { contentKeys, contentMutations, contentQueries, uploadAsset, UploadPartError } from '../content'

const organizationId = 'org-1'
const uploadId = '11111111-1111-4111-8111-111111111111'
const assetId = '22222222-2222-4222-8222-222222222222'
const jobId = '33333333-3333-4333-8333-333333333333'
const MIB = 1024 * 1024
const now = '2026-12-14T00:00:00.000Z'

const asset = {
  id: assetId,
  type: 'image',
  title: 'cover',
  projectId: null,
  source: 'upload',
  sourceUrl: null,
  status: 'processing',
  mime: 'image/png',
  sizeBytes: 20 * MIB,
  durationMs: null,
  width: null,
  height: null,
  tagIds: [],
  createdBy: 'user-1',
  createdAt: now,
  updatedAt: now
}
const session = { uploadId, assetId, partSize: 8 * MIB, partCount: 3, expiresAt: now }

function source(size = 20 * MIB) {
  return { size, slice: vi.fn((start: number, end: number) => ({ size: end - start }) as Blob) }
}

function apiClient(overrides: { status?: unknown } = {}) {
  const get = vi.fn().mockResolvedValue(overrides.status)
  const post = vi.fn(async (url: string, body: { partNumbers?: number[] }) => {
    if (url.endsWith('/uploads')) return session
    if (url.endsWith('/parts')) {
      return { parts: body.partNumbers?.map(partNumber => ({ partNumber, url: `https://s3.test/part/${partNumber}` })) }
    }
    return { asset, jobId }
  })
  const patch = vi.fn().mockResolvedValue(asset)
  return { api: { get, post, patch } as unknown as ApiClient, get, post, patch }
}

describe('content API', () => {
  it('scopes cache keys by organization so switching workspace never reuses data', () => {
    expect(contentKeys.assetList('org-1', { type: 'image' })).not.toEqual(
      contentKeys.assetList('org-2', { type: 'image' })
    )
    expect(contentKeys.asset('org-1', assetId).slice(0, 3)).toEqual(['content', 'org-1', 'assets'])
  })

  it('lists assets under the organization path and validates the response', async () => {
    const { api, get } = apiClient()
    get.mockResolvedValue({ items: [asset], nextCursor: null })
    const query = contentQueries.assets(api, { organizationId, type: 'image', limit: 20 })

    const result = await query.queryFn({ queryKey: query.queryKey, signal: AbortSignal.abort() })

    expect(get).toHaveBeenCalledWith('/organizations/org-1/assets', { params: { type: 'image', limit: 20 } })
    expect(result.items).toHaveLength(1)

    get.mockResolvedValue({ items: [{ ...asset, status: 'unknown' }], nextCursor: null })
    await expect(query.queryFn({ queryKey: query.queryKey, signal: AbortSignal.abort() })).rejects.toThrow()
  })

  it('rejects an empty asset update before it reaches the network', async () => {
    const { api, patch } = apiClient()
    await expect(contentMutations.updateAsset.fn(api, { id: assetId }, { organizationId })).rejects.toThrow()
    expect(patch).not.toHaveBeenCalled()

    await contentMutations.updateAsset.fn(api, { id: assetId, title: 'renamed' }, { organizationId })
    expect(patch).toHaveBeenCalledWith(`/organizations/org-1/assets/${assetId}`, { title: 'renamed' })
  })
})

describe('uploadAsset', () => {
  it('uploads every part straight to object storage and completes with the returned ETags', async () => {
    const { api, post } = apiClient()
    const file = source()
    const transport = vi.fn(async ({ url }: { url: string }) => `"etag-${url.split('/').pop()}"`)
    const progress: number[] = []

    const result = await uploadAsset(api, {
      organizationId,
      source: file,
      request: { filename: 'cover.png', mime: 'image/png' },
      transport,
      onProgress: value => progress.push(value.uploadedBytes)
    })

    expect(post).toHaveBeenNthCalledWith(
      1,
      '/organizations/org-1/uploads',
      { filename: 'cover.png', mime: 'image/png', sizeBytes: 20 * MIB, source: 'upload' },
      { signal: undefined }
    )
    expect(file.slice.mock.calls.sort(([a], [b]) => a - b)).toEqual([
      [0, 8 * MIB],
      [8 * MIB, 16 * MIB],
      [16 * MIB, 20 * MIB]
    ])
    expect(post).toHaveBeenLastCalledWith(
      `/organizations/org-1/uploads/${uploadId}/complete`,
      {
        parts: [
          { partNumber: 1, etag: '"etag-1"' },
          { partNumber: 2, etag: '"etag-2"' },
          { partNumber: 3, etag: '"etag-3"' }
        ]
      },
      { signal: undefined }
    )
    expect(progress[0]).toBe(0)
    expect(progress.at(-1)).toBe(20 * MIB)
    expect(result.asset.id).toBe(assetId)
  })

  it('resumes by uploading only the parts object storage does not hold in full', async () => {
    const { api, post } = apiClient({
      status: {
        ...session,
        uploadedParts: [
          { partNumber: 1, etag: 'done-1', sizeBytes: 8 * MIB },
          // A part cut off mid-transfer has the wrong size and must be sent again.
          { partNumber: 2, etag: 'partial-2', sizeBytes: MIB }
        ]
      }
    })
    const transport = vi.fn(async ({ url }: { url: string }) => `new-${url.split('/').pop()}`)

    await uploadAsset(api, { organizationId, source: source(), resumeUploadId: uploadId, transport })

    expect(transport).toHaveBeenCalledTimes(2)
    expect(post).toHaveBeenCalledWith(
      `/organizations/org-1/uploads/${uploadId}/parts`,
      { partNumbers: [2, 3] },
      { signal: undefined }
    )
    expect(post).toHaveBeenLastCalledWith(
      `/organizations/org-1/uploads/${uploadId}/complete`,
      {
        parts: [
          { partNumber: 1, etag: 'done-1' },
          { partNumber: 2, etag: 'new-2' },
          { partNumber: 3, etag: 'new-3' }
        ]
      },
      { signal: undefined }
    )
  })

  it('reports the failed part with the upload id so the caller can resume, and does not complete', async () => {
    const { api, post } = apiClient()
    const transport = vi.fn(async ({ url }: { url: string }) => {
      if (url.endsWith('/2')) throw new Error('HTTP 503')
      return 'etag'
    })

    const failure = await uploadAsset(api, {
      organizationId,
      source: source(),
      request: { filename: 'cover.png', mime: 'image/png' },
      concurrency: 1,
      transport
    }).catch(error => error)

    expect(failure).toBeInstanceOf(UploadPartError)
    expect(failure).toMatchObject({ partNumber: 2, status: 503, uploadId })
    expect(post.mock.calls.some(([url]) => String(url).endsWith('/complete'))).toBe(false)
  })

  it('stops before sending more parts once the caller aborts', async () => {
    const { api, post } = apiClient()
    const controller = new AbortController()
    const transport = vi.fn(async () => {
      controller.abort()
      return 'etag'
    })

    await expect(
      uploadAsset(api, {
        organizationId,
        source: source(),
        request: { filename: 'cover.png', mime: 'image/png' },
        concurrency: 1,
        signal: controller.signal,
        transport
      })
    ).rejects.toThrow()
    expect(transport).toHaveBeenCalledTimes(1)
    expect(post.mock.calls.some(([url]) => String(url).endsWith('/complete'))).toBe(false)
  })

  it('requires the request details for a new upload', async () => {
    const { api } = apiClient()
    await expect(uploadAsset(api, { organizationId, source: source() })).rejects.toThrow(/request/)
  })
})
