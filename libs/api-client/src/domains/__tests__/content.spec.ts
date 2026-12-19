import type { ApiClient } from '../../lib/client'

import { describe, expect, it, vi } from 'vitest'

import {
  assetFilterFromSavedView,
  contentKeys,
  contentMutations,
  contentQueries,
  contentRequests,
  uploadAsset,
  UploadPartError
} from '../content'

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
  sourceTitle: null,
  status: 'processing',
  mime: 'image/png',
  sizeBytes: 20 * MIB,
  durationMs: null,
  width: null,
  height: null,
  tagIds: [],
  duplicateOfId: null,
  thumbnailUrl: null,
  deletedAt: null,
  createdBy: 'user-1',
  createdAt: now,
  updatedAt: now
}
const session = { uploadId, assetId, partSize: 8 * MIB, partCount: 3, expiresAt: now }

function source(size = 20 * MIB) {
  return { size, slice: vi.fn((start: number, end: number) => ({ size: end - start }) as Blob) }
}

function apiClient(overrides: { status?: unknown; session?: unknown } = {}) {
  const get = vi.fn().mockResolvedValue(overrides.status)
  const post = vi.fn(async (url: string, body: { partNumbers?: number[] }) => {
    if (url.endsWith('/uploads')) return overrides.session ?? session
    if (url.endsWith('/parts')) {
      return { parts: body.partNumbers?.map(partNumber => ({ partNumber, url: `https://s3.test/part/${partNumber}` })) }
    }
    return { asset, jobId }
  })
  const patch = vi.fn().mockResolvedValue(asset)
  const del = vi.fn(async () => ({ id: assetId }))
  return { api: { get, post, patch, delete: del } as unknown as ApiClient, get, post, patch, del }
}

describe('content API', () => {
  it('scopes cache keys by organization so switching workspace never reuses data', () => {
    expect(contentKeys.assetList('org-1', { types: ['image'] })).not.toEqual(
      contentKeys.assetList('org-2', { types: ['image'] })
    )
    expect(contentKeys.savedViews('org-1')).toEqual(['content', 'org-1', 'views'])
    expect(contentKeys.asset('org-1', assetId).slice(0, 3)).toEqual(['content', 'org-1', 'assets'])
  })

  it('lists assets under the organization path and validates the response', async () => {
    const { api, get } = apiClient()
    get.mockResolvedValue({ items: [asset], nextCursor: null })
    const query = contentQueries.assets(api, { organizationId, types: ['image'], limit: 20 })

    const result = await query.queryFn({ queryKey: query.queryKey, signal: AbortSignal.abort() })

    expect(get).toHaveBeenCalledWith('/organizations/org-1/assets', { params: { types: 'image', limit: 20 } })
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

describe('@m1.1 library API', () => {
  const tagId = '44444444-4444-4444-8444-444444444444'
  const viewId = '55555555-5555-4555-8555-555555555555'
  const view = {
    id: viewId,
    name: 'Launch videos',
    filter: { types: ['video'], range: 'last7d' },
    sortOrder: 0,
    createdAt: now,
    updatedAt: now
  }

  it('P-4.1 sends list filters as comma-separated values and leaves unset conditions out', async () => {
    const { api, get } = apiClient()
    get.mockResolvedValue({ items: [], nextCursor: null })
    const run = async (filter: Parameters<typeof contentQueries.assets>[1]) => {
      const query = contentQueries.assets(api, filter)
      await query.queryFn({ queryKey: query.queryKey, signal: AbortSignal.abort() })
      return get.mock.lastCall?.[1]
    }

    expect(
      await run({
        organizationId,
        types: ['video', 'image'],
        tagIds: [tagId, assetId],
        projectId: 'none',
        createdFrom: now,
        q: 'coast',
        trashed: true
      })
    ).toEqual({
      params: {
        types: 'video,image',
        tagIds: `${tagId},${assetId}`,
        projectId: 'none',
        createdFrom: now,
        q: 'coast',
        trashed: 'true'
      }
    })
    expect(await run({ organizationId, types: [], tagIds: [], trashed: false })).toEqual({ params: {} })
  })

  it('P-4.1 expands a saved view into the filter for the current moment', () => {
    const clock = new Date('2026-12-17T12:00:00.000Z')
    expect(assetFilterFromSavedView({ types: ['video'], range: 'last7d' }, clock)).toEqual({
      types: ['video'],
      createdFrom: '2026-12-10T12:00:00.000Z'
    })
    expect(assetFilterFromSavedView({ projectId: 'none', createdFrom: now }, clock)).toEqual({
      projectId: 'none',
      createdFrom: now
    })
  })

  it('P-4.5 trashes, restores and purges through their own routes', async () => {
    const { api, post, del } = apiClient()
    post.mockResolvedValueOnce(asset)
    await contentMutations.deleteAsset.fn(api, { id: assetId }, { organizationId })
    await contentMutations.restoreAsset.fn(api, { id: assetId }, { organizationId })
    await contentMutations.purgeAsset.fn(api, { id: assetId }, { organizationId })
    expect(del.mock.calls).toEqual([
      [`/organizations/org-1/assets/${assetId}`],
      [`/organizations/org-1/assets/${assetId}/permanent`]
    ])
    expect(post).toHaveBeenCalledWith(`/organizations/org-1/assets/${assetId}/restore`)
  })

  it('P-7.2 retries a failed job through its own route and validates the job that comes back', async () => {
    const job = {
      id: jobId,
      type: 'media.extract-metadata',
      status: 'queued',
      progress: 0,
      assetId,
      assetTitle: 'cover',
      parentRunId: null,
      attempts: 1,
      error: null,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      finishedAt: null
    }
    const { api, post } = apiClient()
    post.mockResolvedValueOnce(job)
    expect(await contentMutations.retryJob.fn(api, { id: jobId }, { organizationId })).toEqual(job)
    expect(post).toHaveBeenCalledWith(`/organizations/org-1/jobs/${jobId}/retry`)
    post.mockResolvedValueOnce({ ...job, assetTitle: undefined })
    await expect(contentMutations.retryJob.fn(api, { id: jobId }, { organizationId })).rejects.toThrow()
  })

  it('P-7.1 reads usage under the organization and validates it', async () => {
    const usage = {
      assetCount: 1,
      trashedCount: 0,
      storageBytes: 5_000_000_000,
      byType: [{ type: 'video', count: 1, bytes: 5_000_000_000 }]
    }
    const { api, get } = apiClient({ status: usage })
    expect(await contentRequests.getUsage(api, { organizationId })).toEqual(usage)
    expect(get).toHaveBeenCalledWith('/organizations/org-1/usage')
    expect(contentQueries.usage(api, { organizationId }).queryKey).toEqual(['content', 'org-1', 'usage'])
    get.mockResolvedValueOnce({ ...usage, storageBytes: -1 })
    await expect(contentRequests.getUsage(api, { organizationId })).rejects.toThrow()
  })

  it('C-1.1 asks the server to download a web image under an id the caller chose', async () => {
    const { api, post } = apiClient({ status: { jobId } })
    const request = {
      id: jobId,
      url: 'https://images.example.com/harbor.jpg',
      sourceUrl: 'https://example.com/gallery',
      sourceTitle: ' Gallery '
    }
    expect(await contentRequests.ingestImage(api, { organizationId, ...request })).toEqual({ jobId })
    expect(post).toHaveBeenCalledWith('/organizations/org-1/ingest/image', { ...request, sourceTitle: 'Gallery' })

    // Nothing is sent for an address the server would refuse, and a malformed answer is not trusted.
    post.mockClear()
    for (const bad of [
      { ...request, url: 'blob:https://example.com/1' },
      { ...request, id: 'x' }
    ]) {
      await expect(contentRequests.ingestImage(api, { organizationId, ...bad })).rejects.toThrow()
    }
    expect(post).not.toHaveBeenCalled()
    post.mockResolvedValueOnce({ jobId: 'not-an-id' })
    await expect(contentRequests.ingestImage(api, { organizationId, ...request })).rejects.toThrow()
  })

  it('@m1.4 C-3.2 asks the server to collect a shared link under an id the caller chose', async () => {
    const { api, post } = apiClient({ status: { jobId } })
    const request = { id: jobId, url: 'https://blog.example.com/posts/harbor', sourceTitle: ' Harbor ' }
    expect(await contentRequests.ingestUrl(api, { organizationId, ...request })).toEqual({ jobId })
    expect(post).toHaveBeenCalledWith('/organizations/org-1/ingest/url', { ...request, sourceTitle: 'Harbor' })

    // Nothing is sent for an address the server would refuse, and a malformed answer is not trusted.
    post.mockClear()
    await expect(contentRequests.ingestUrl(api, { organizationId, ...request, url: 'about:blank' })).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
    post.mockResolvedValueOnce({ jobId: 'not-an-id' })
    await expect(contentRequests.ingestUrl(api, { organizationId, ...request })).rejects.toThrow()
  })

  it('@m1.4 D5 reads and marks notifications in one organization and registers the phone for pushes', async () => {
    const notification = {
      id: jobId,
      kind: 'job.succeeded',
      jobId,
      jobType: 'ingest.web',
      assetId: null,
      title: 'Harbor',
      errorCode: null,
      readAt: null,
      createdAt: '2026-12-19T12:00:00.000Z'
    }
    const { api, get, post } = apiClient()
    get.mockResolvedValueOnce({ items: [notification], nextCursor: null, unread: 1 })
    expect(await contentRequests.listNotifications(api, { organizationId, limit: 20 })).toEqual({
      items: [notification],
      nextCursor: null,
      unread: 1
    })
    expect(get).toHaveBeenCalledWith('/organizations/org-1/notifications', { params: { limit: 20 } })
    // An answer without the unread count is not trusted.
    get.mockResolvedValueOnce({ items: [notification], nextCursor: null })
    await expect(contentRequests.listNotifications(api, { organizationId })).rejects.toThrow()

    post.mockResolvedValueOnce({ unread: 0 })
    expect(await contentRequests.markNotificationsRead(api, { organizationId, ids: [jobId] })).toEqual({ unread: 0 })
    expect(post).toHaveBeenLastCalledWith('/organizations/org-1/notifications/read', { ids: [jobId] })
    post.mockResolvedValueOnce({ unread: 0 })
    await contentRequests.markNotificationsRead(api, { organizationId })
    expect(post).toHaveBeenLastCalledWith('/organizations/org-1/notifications/read', {})

    post.mockResolvedValueOnce({ registered: true })
    const device = { token: ' ExponentPushToken[one] ', platform: 'ios' as const, locale: 'zh-Hans-CN' }
    expect(await contentRequests.registerPushDevice(api, device)).toEqual({ registered: true })
    expect(post).toHaveBeenLastCalledWith('/push-devices', { ...device, token: 'ExponentPushToken[one]' })
    post.mockResolvedValueOnce({ registered: false })
    expect(await contentRequests.removePushDevice(api, 'ExponentPushToken[one]')).toEqual({ registered: false })
    expect(post).toHaveBeenLastCalledWith('/push-devices/remove', { token: 'ExponentPushToken[one]' })

    // Nothing is sent for a request the server would refuse.
    post.mockClear()
    await expect(contentRequests.removePushDevice(api, '')).rejects.toThrow()
    await expect(contentRequests.registerPushDevice(api, { token: 'x', platform: 'web' as never })).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
  })

  it("C-1.4 asks which sites videos can be saved from, and for a page's video to be downloaded", async () => {
    const rule = { site: 'youtube', hosts: ['www.youtube.com'], pages: ['^/watch'], player: 'video' }
    const { api, get, post } = apiClient({ status: { jobId } })
    get.mockResolvedValueOnce({ sites: [rule] })
    expect(await contentRequests.listVideoSites(api)).toEqual([rule])
    expect(get).toHaveBeenCalledWith('/video-sites')
    // A rule the client could not use is not trusted.
    get.mockResolvedValueOnce({ sites: [{ ...rule, pages: ['('] }] })
    await expect(contentRequests.listVideoSites(api)).rejects.toThrow()

    const request = { id: jobId, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', sourceTitle: ' A talk ' }
    expect(await contentRequests.ingestVideo(api, { organizationId, ...request })).toEqual({ jobId })
    expect(post).toHaveBeenCalledWith('/organizations/org-1/ingest/video', { ...request, sourceTitle: 'A talk' })
    post.mockClear()
    await expect(contentRequests.ingestVideo(api, { organizationId, ...request, url: 'about:blank' })).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
  })

  it('asks for a signed download URL per version and validates it', async () => {
    const versionId = '00000000-0000-4000-8000-0000000000aa'
    const download = { url: 'https://s3.test/file?X-Amz-Signature=abc', expiresAt: now }
    const { api, get } = apiClient({ status: download })
    expect(
      await contentRequests.getVersionDownload(api, { organizationId, id: assetId, versionId, disposition: 'inline' })
    ).toEqual(download)
    expect(get).toHaveBeenCalledWith(`/organizations/org-1/assets/${assetId}/versions/${versionId}/download`, {
      params: { disposition: 'inline' }
    })
    get.mockResolvedValueOnce({ url: 'not a url', expiresAt: now })
    await expect(contentRequests.getVersionDownload(api, { organizationId, id: assetId, versionId })).rejects.toThrow()
  })

  it('P-4.3 validates a batch before it reaches the network', async () => {
    const { api, post } = apiClient()
    post.mockResolvedValueOnce({ ids: [assetId] })
    const body = { ids: [assetId], action: { type: 'addTags' as const, tagIds: [tagId] } }
    expect(await contentMutations.batchAssets.fn(api, body, { organizationId })).toEqual({ ids: [assetId] })
    expect(post).toHaveBeenCalledWith('/organizations/org-1/assets/batch', body)

    post.mockClear()
    await expect(
      contentMutations.batchAssets.fn(api, { ids: [], action: { type: 'trash' } }, { organizationId })
    ).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
  })

  it('P-4.1 lists, creates, updates and deletes saved views under the organization', async () => {
    const { api, get, post, patch, del } = apiClient()
    get.mockResolvedValue({ items: [view] })
    const query = contentQueries.savedViews(api, { organizationId })
    expect((await query.queryFn({ queryKey: query.queryKey, signal: AbortSignal.abort() })).items).toEqual([view])
    expect(get).toHaveBeenCalledWith('/organizations/org-1/views')

    post.mockResolvedValueOnce(view)
    await contentMutations.createSavedView.fn(
      api,
      { name: ' Launch videos ', filter: view.filter as never },
      { organizationId }
    )
    expect(post).toHaveBeenCalledWith('/organizations/org-1/views', { name: 'Launch videos', filter: view.filter })

    patch.mockResolvedValueOnce({ ...view, sortOrder: 2 })
    await contentMutations.updateSavedView.fn(api, { id: viewId, sortOrder: 2 }, { organizationId })
    expect(patch).toHaveBeenCalledWith(`/organizations/org-1/views/${viewId}`, { sortOrder: 2 })
    await expect(contentMutations.updateSavedView.fn(api, { id: viewId }, { organizationId })).rejects.toThrow()

    await contentMutations.deleteSavedView.fn(api, { id: viewId }, { organizationId })
    expect(del).toHaveBeenLastCalledWith(`/organizations/org-1/views/${viewId}`)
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

  it('@m1.4 C-2.3 sends a whole file as one part of any shape and reports progress inside the part', async () => {
    const size = 20 * MIB
    const { api, post } = apiClient({ session: { ...session, partSize: size, partCount: 1 } })
    // What a phone hands over: the file on disk, not a Blob.
    const file = { uri: 'file:///videos/launch.mp4' }
    const slice = vi.fn(() => file)
    const sent: Array<typeof file> = []
    const progress: number[] = []

    await uploadAsset<typeof file>(api, {
      organizationId,
      source: { size, slice },
      request: { filename: 'launch.mp4', mime: 'video/mp4', singlePart: true },
      transport: async ({ body, onProgress }) => {
        sent.push(body)
        onProgress?.(5 * MIB)
        onProgress?.(size + 123)
        return '"etag-whole"'
      },
      onProgress: value => progress.push(value.uploadedBytes)
    })

    expect(post).toHaveBeenNthCalledWith(
      1,
      '/organizations/org-1/uploads',
      { filename: 'launch.mp4', mime: 'video/mp4', sizeBytes: size, source: 'upload', singlePart: true },
      { signal: undefined }
    )
    expect(slice).toHaveBeenCalledExactlyOnceWith(0, size)
    expect(sent).toEqual([file])
    // Never more than the file, and the finished part is counted once.
    expect(progress).toEqual([0, 5 * MIB, size, size])
    expect(post).toHaveBeenLastCalledWith(
      `/organizations/org-1/uploads/${uploadId}/complete`,
      { parts: [{ partNumber: 1, etag: '"etag-whole"' }] },
      { signal: undefined }
    )
  })

  it('takes back the bytes of a part that failed half-way', async () => {
    const { api } = apiClient()
    const progress: number[] = []

    await uploadAsset(api, {
      organizationId,
      source: source(),
      concurrency: 1,
      request: { filename: 'cover.png', mime: 'image/png' },
      transport: async ({ onProgress }) => {
        onProgress?.(3 * MIB)
        throw new Error('HTTP 500')
      },
      onProgress: value => progress.push(value.uploadedBytes)
    }).catch(() => undefined)

    expect(progress).toEqual([0, 3 * MIB, 0])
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
