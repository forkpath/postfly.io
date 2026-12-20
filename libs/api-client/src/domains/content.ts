import type { ApiClient } from '../lib/client'
import type {
  Asset,
  AssetBatchReq,
  AssetBatchRes,
  AssetDetail,
  AssetFilter,
  CompleteUploadRes,
  CreateProjectReq,
  CreateSavedViewReq,
  CreateTagReq,
  CreateUploadReq,
  IngestImageReq,
  IngestUrlReq,
  IngestVideoReq,
  Job,
  ListAssetsRes,
  ListJobsRes,
  ListNotificationsRes,
  ListProjectsRes,
  ListSavedViewsRes,
  ListTagsRes,
  MarkNotificationsReadRes,
  Project,
  RegisterPushDeviceReq,
  SavedView,
  SavedViewFilter,
  Tag,
  UpdateAssetReq,
  UpdateProjectReq,
  UpdateSavedViewReq,
  UpdateTagReq,
  UploadSession,
  Usage,
  VersionDownloadReq
} from '@libs/asset-contract'

import {
  assetBatchReqSchema,
  assetBatchResSchema,
  assetDetailSchema,
  assetSchema,
  completeUploadResSchema,
  createProjectReqSchema,
  createSavedViewReqSchema,
  createTagReqSchema,
  createUploadReqSchema,
  ingestImageReqSchema,
  ingestImageResSchema,
  ingestUrlReqSchema,
  ingestUrlResSchema,
  ingestVideoReqSchema,
  ingestVideoResSchema,
  jobSchema,
  listAssetsResSchema,
  listJobsResSchema,
  listNotificationsResSchema,
  listProjectsResSchema,
  listSavedViewsResSchema,
  listTagsResSchema,
  listVideoSitesResSchema,
  markNotificationsReadReqSchema,
  markNotificationsReadResSchema,
  projectSchema,
  pushDeviceResSchema,
  registerPushDeviceReqSchema,
  removePushDeviceReqSchema,
  savedViewRangeStart,
  savedViewSchema,
  signUploadPartsResSchema,
  tagSchema,
  updateAssetReqSchema,
  updateProjectReqSchema,
  updateSavedViewReqSchema,
  updateTagReqSchema,
  UPLOAD_MAX_SIGNED_PARTS,
  uploadPartRange,
  uploadSessionSchema,
  uploadStatusResSchema,
  usageSchema,
  versionDownloadResSchema
} from '@libs/asset-contract'

import { createMutationWithParamsFactory, createQueryOptionsWithParams } from '../lib/queries/factory'

/**
 * 内容域（资产、项目、标签、任务、上传）。
 *
 * 所有接口都挂在 `/organizations/:organizationId/` 下。组织 id 由可信的界面状态（当前工作区）传入，
 * 服务端每次请求都会核对成员身份；这里把它放进 cache key，切换工作区时不会串数据。
 */
interface OrganizationScope {
  organizationId: string
}

/** Library 的筛选条件：各条件取交集，多个标签表示「同时带有」。 */
export interface AssetListFilter extends AssetFilter {
  /** true 时列出回收站。 */
  trashed?: boolean
  cursor?: string
  limit?: number
}

/** 列表类参数拼成 `a,b,c`；未设置的条件不出现在查询串里。 */
function assetListParams({ types, tagIds, trashed, ...rest }: AssetListFilter) {
  return {
    ...rest,
    ...(types?.length ? { types: types.join(',') } : {}),
    ...(tagIds?.length ? { tagIds: tagIds.join(',') } : {}),
    ...(trashed ? { trashed: 'true' } : {})
  }
}

/**
 * 把保存的视图换算成当前时刻的列表筛选条件：相对时间段（如「最近 7 天」）按 `now` 展开成起始时间。
 */
export function assetFilterFromSavedView({ range, ...filter }: SavedViewFilter, now: Date = new Date()): AssetFilter {
  return range ? { ...filter, createdFrom: savedViewRangeStart(range, now).toISOString() } : filter
}

export interface JobListFilter {
  status?: Job['status']
  assetId?: string
  cursor?: string
  limit?: number
}

const base = (organizationId: string) => `/organizations/${encodeURIComponent(organizationId)}`

export const contentKeys = {
  all: ['content'] as const,
  organization: (organizationId: string) => [...contentKeys.all, organizationId] as const,
  assets: (organizationId: string) => [...contentKeys.organization(organizationId), 'assets'] as const,
  assetList: (organizationId: string, filter: AssetListFilter = {}) =>
    [...contentKeys.assets(organizationId), 'list', filter] as const,
  asset: (organizationId: string, id: string) => [...contentKeys.assets(organizationId), 'detail', id] as const,
  projects: (organizationId: string) => [...contentKeys.organization(organizationId), 'projects'] as const,
  tags: (organizationId: string) => [...contentKeys.organization(organizationId), 'tags'] as const,
  savedViews: (organizationId: string) => [...contentKeys.organization(organizationId), 'views'] as const,
  jobs: (organizationId: string) => [...contentKeys.organization(organizationId), 'jobs'] as const,
  jobList: (organizationId: string, filter: JobListFilter = {}) =>
    [...contentKeys.jobs(organizationId), 'list', filter] as const,
  job: (organizationId: string, id: string) => [...contentKeys.jobs(organizationId), 'detail', id] as const,
  usage: (organizationId: string) => [...contentKeys.organization(organizationId), 'usage'] as const,
  notifications: (organizationId: string) => [...contentKeys.organization(organizationId), 'notifications'] as const
} as const

export type ContentKeys = typeof contentKeys

/** 原始请求函数：返回值都经过契约校验，供 query、mutation 和无限滚动复用。 */
export const contentRequests = {
  listAssets: async (api: ApiClient, { organizationId, ...filter }: OrganizationScope & AssetListFilter) =>
    listAssetsResSchema.parse(
      await api.get<unknown>(`${base(organizationId)}/assets`, { params: assetListParams(filter) })
    ),
  getAsset: async (api: ApiClient, { organizationId, id }: OrganizationScope & { id: string }) =>
    assetDetailSchema.parse(await api.get<unknown>(`${base(organizationId)}/assets/${id}`)),
  /** 取某个版本文件的限时直链；每次调用都重新签发，不进缓存。 */
  getVersionDownload: async (
    api: ApiClient,
    {
      organizationId,
      id,
      versionId,
      disposition
    }: OrganizationScope & { id: string; versionId: string } & Partial<VersionDownloadReq>
  ) =>
    versionDownloadResSchema.parse(
      await api.get<unknown>(`${base(organizationId)}/assets/${id}/versions/${versionId}/download`, {
        params: disposition ? { disposition } : {}
      })
    ),
  listProjects: async (api: ApiClient, { organizationId }: OrganizationScope) =>
    listProjectsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/projects`)),
  listTags: async (api: ApiClient, { organizationId }: OrganizationScope) =>
    listTagsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/tags`)),
  listSavedViews: async (api: ApiClient, { organizationId }: OrganizationScope) =>
    listSavedViewsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/views`)),
  listJobs: async (api: ApiClient, { organizationId, ...filter }: OrganizationScope & JobListFilter) =>
    listJobsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/jobs`, { params: filter })),
  getJob: async (api: ApiClient, { organizationId, id }: OrganizationScope & { id: string }) =>
    jobSchema.parse(await api.get<unknown>(`${base(organizationId)}/jobs/${id}`)),
  getUsage: async (api: ApiClient, { organizationId }: OrganizationScope) =>
    usageSchema.parse(await api.get<unknown>(`${base(organizationId)}/usage`)),
  /**
   * Asks the server to download an image from the web into the library, for one the client cannot
   * read itself. `id` is chosen by the caller: repeating the call with it queues nothing new.
   */
  ingestImage: async (api: ApiClient, { organizationId, ...request }: OrganizationScope & IngestImageReq) =>
    ingestImageResSchema.parse(
      await api.post<unknown>(`${base(organizationId)}/ingest/image`, ingestImageReqSchema.parse(request))
    ),
  /**
   * Asks the server to collect a link: a web page becomes a document, a link to an image an image.
   * `id` is chosen by the caller: repeating the call with it queues nothing new.
   */
  ingestUrl: async (api: ApiClient, { organizationId, ...request }: OrganizationScope & IngestUrlReq) =>
    ingestUrlResSchema.parse(
      await api.post<unknown>(`${base(organizationId)}/ingest/url`, ingestUrlReqSchema.parse(request))
    ),
  /**
   * Asks the server to download the video of a page on a supported site. Refused with 400
   * `site_not_enabled` unless that site is switched on. `id` is chosen by the caller: repeating
   * the call with it queues nothing new.
   */
  ingestVideo: async (api: ApiClient, { organizationId, ...request }: OrganizationScope & IngestVideoReq) =>
    ingestVideoResSchema.parse(
      await api.post<unknown>(`${base(organizationId)}/ingest/video`, ingestVideoReqSchema.parse(request))
    ),
  /** What this person was told about their finished jobs in the organization, newest first. */
  listNotifications: async (
    api: ApiClient,
    { organizationId, ...page }: OrganizationScope & { cursor?: string; limit?: number }
  ) =>
    listNotificationsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/notifications`, { params: page })),
  /** Marks the named notifications read, or every unread one without `ids`. Answers what is still unread. */
  markNotificationsRead: async (api: ApiClient, { organizationId, ids }: OrganizationScope & { ids?: string[] }) =>
    markNotificationsReadResSchema.parse(
      await api.post<unknown>(
        `${base(organizationId)}/notifications/read`,
        markNotificationsReadReqSchema.parse(ids ? { ids } : {})
      )
    ),
  /** Tells the server where to reach this phone. Sent on every launch; the phone follows whoever is signed in. */
  registerPushDevice: async (api: ApiClient, request: RegisterPushDeviceReq) =>
    pushDeviceResSchema.parse(await api.post<unknown>('/push-devices', registerPushDeviceReqSchema.parse(request))),
  /** Stops pushes to this phone, before signing out on it. */
  removePushDevice: async (api: ApiClient, token: string) =>
    pushDeviceResSchema.parse(
      await api.post<unknown>('/push-devices/remove', removePushDeviceReqSchema.parse({ token }))
    ),
  /** The sites videos can be saved from right now, with how their video pages are recognised. No session needed. */
  listVideoSites: async (api: ApiClient) => listVideoSitesResSchema.parse(await api.get<unknown>('/video-sites')).sites
}

export const contentQueries = {
  assets: createQueryOptionsWithParams<ListAssetsRes, Error, ListAssetsRes, OrganizationScope & AssetListFilter>(
    (api, { organizationId, ...filter }) => ({
      queryKey: contentKeys.assetList(organizationId, filter),
      queryFn: () => contentRequests.listAssets(api, { organizationId, ...filter })
    })
  ),
  asset: createQueryOptionsWithParams<AssetDetail, Error, AssetDetail, OrganizationScope & { id: string }>(
    (api, params) => ({
      queryKey: contentKeys.asset(params.organizationId, params.id),
      queryFn: () => contentRequests.getAsset(api, params)
    })
  ),
  projects: createQueryOptionsWithParams<ListProjectsRes, Error, ListProjectsRes, OrganizationScope>((api, params) => ({
    queryKey: contentKeys.projects(params.organizationId),
    queryFn: () => contentRequests.listProjects(api, params)
  })),
  tags: createQueryOptionsWithParams<ListTagsRes, Error, ListTagsRes, OrganizationScope>((api, params) => ({
    queryKey: contentKeys.tags(params.organizationId),
    queryFn: () => contentRequests.listTags(api, params)
  })),
  savedViews: createQueryOptionsWithParams<ListSavedViewsRes, Error, ListSavedViewsRes, OrganizationScope>(
    (api, params) => ({
      queryKey: contentKeys.savedViews(params.organizationId),
      queryFn: () => contentRequests.listSavedViews(api, params)
    })
  ),
  jobs: createQueryOptionsWithParams<ListJobsRes, Error, ListJobsRes, OrganizationScope & JobListFilter>(
    (api, { organizationId, ...filter }) => ({
      queryKey: contentKeys.jobList(organizationId, filter),
      queryFn: () => contentRequests.listJobs(api, { organizationId, ...filter })
    })
  ),
  job: createQueryOptionsWithParams<Job, Error, Job, OrganizationScope & { id: string }>((api, params) => ({
    queryKey: contentKeys.job(params.organizationId, params.id),
    queryFn: () => contentRequests.getJob(api, params)
  })),
  /** 资产数量和占用的存储空间。 */
  usage: createQueryOptionsWithParams<Usage, Error, Usage, OrganizationScope>((api, params) => ({
    queryKey: contentKeys.usage(params.organizationId),
    queryFn: () => contentRequests.getUsage(api, params)
  })),
  /** What this person was told about their finished jobs, newest first, with the unread count. */
  notifications: createQueryOptionsWithParams<
    ListNotificationsRes,
    Error,
    ListNotificationsRes,
    OrganizationScope & { limit?: number }
  >((api, params) => ({
    queryKey: contentKeys.notifications(params.organizationId),
    queryFn: () => contentRequests.listNotifications(api, params)
  }))
}

export const contentMutations = {
  updateAsset: createMutationWithParamsFactory<Asset, Error, { id: string } & UpdateAssetReq, OrganizationScope>(
    async (api, { id, ...data }, { organizationId }) =>
      assetSchema.parse(
        await api.patch<unknown>(`${base(organizationId)}/assets/${id}`, updateAssetReqSchema.parse(data))
      )
  ),
  /** 移入回收站；30 天内可以恢复。 */
  deleteAsset: createMutationWithParamsFactory<{ id: string }, Error, { id: string }, OrganizationScope>(
    (api, { id }, { organizationId }) => api.delete<{ id: string }>(`${base(organizationId)}/assets/${id}`)
  ),
  restoreAsset: createMutationWithParamsFactory<Asset, Error, { id: string }, OrganizationScope>(
    async (api, { id }, { organizationId }) =>
      assetSchema.parse(await api.post<unknown>(`${base(organizationId)}/assets/${id}/restore`))
  ),
  /** 把回收站里的资产连同文件彻底删除。 */
  purgeAsset: createMutationWithParamsFactory<{ id: string }, Error, { id: string }, OrganizationScope>(
    (api, { id }, { organizationId }) => api.delete<{ id: string }>(`${base(organizationId)}/assets/${id}/permanent`)
  ),
  /** 对一批资产执行同一个操作；返回实际生效的资产 id。 */
  batchAssets: createMutationWithParamsFactory<AssetBatchRes, Error, AssetBatchReq, OrganizationScope>(
    async (api, data, { organizationId }) =>
      assetBatchResSchema.parse(
        await api.post<unknown>(`${base(organizationId)}/assets/batch`, assetBatchReqSchema.parse(data))
      )
  ),
  /** Marks the named notifications read, or every unread one without `ids`. */
  markNotificationsRead: createMutationWithParamsFactory<
    MarkNotificationsReadRes,
    Error,
    { ids?: string[] },
    OrganizationScope
  >((api, { ids }, { organizationId }) => contentRequests.markNotificationsRead(api, { organizationId, ids })),
  /** 把一个失败的任务重新排队；只有 failed 状态可以重试。 */
  retryJob: createMutationWithParamsFactory<Job, Error, { id: string }, OrganizationScope>(
    async (api, { id }, { organizationId }) =>
      jobSchema.parse(await api.post<unknown>(`${base(organizationId)}/jobs/${id}/retry`))
  ),
  createSavedView: createMutationWithParamsFactory<SavedView, Error, CreateSavedViewReq, OrganizationScope>(
    async (api, data, { organizationId }) =>
      savedViewSchema.parse(
        await api.post<unknown>(`${base(organizationId)}/views`, createSavedViewReqSchema.parse(data))
      )
  ),
  updateSavedView: createMutationWithParamsFactory<
    SavedView,
    Error,
    { id: string } & UpdateSavedViewReq,
    OrganizationScope
  >(async (api, { id, ...data }, { organizationId }) =>
    savedViewSchema.parse(
      await api.patch<unknown>(`${base(organizationId)}/views/${id}`, updateSavedViewReqSchema.parse(data))
    )
  ),
  deleteSavedView: createMutationWithParamsFactory<{ id: string }, Error, { id: string }, OrganizationScope>(
    (api, { id }, { organizationId }) => api.delete<{ id: string }>(`${base(organizationId)}/views/${id}`)
  ),
  createProject: createMutationWithParamsFactory<Project, Error, CreateProjectReq, OrganizationScope>(
    async (api, data, { organizationId }) =>
      projectSchema.parse(
        await api.post<unknown>(`${base(organizationId)}/projects`, createProjectReqSchema.parse(data))
      )
  ),
  updateProject: createMutationWithParamsFactory<Project, Error, { id: string } & UpdateProjectReq, OrganizationScope>(
    async (api, { id, ...data }, { organizationId }) =>
      projectSchema.parse(
        await api.patch<unknown>(`${base(organizationId)}/projects/${id}`, updateProjectReqSchema.parse(data))
      )
  ),
  deleteProject: createMutationWithParamsFactory<{ id: string }, Error, { id: string }, OrganizationScope>(
    (api, { id }, { organizationId }) => api.delete<{ id: string }>(`${base(organizationId)}/projects/${id}`)
  ),
  createTag: createMutationWithParamsFactory<Tag, Error, CreateTagReq, OrganizationScope>(
    async (api, data, { organizationId }) =>
      tagSchema.parse(await api.post<unknown>(`${base(organizationId)}/tags`, createTagReqSchema.parse(data)))
  ),
  updateTag: createMutationWithParamsFactory<Tag, Error, { id: string } & UpdateTagReq, OrganizationScope>(
    async (api, { id, ...data }, { organizationId }) =>
      tagSchema.parse(await api.patch<unknown>(`${base(organizationId)}/tags/${id}`, updateTagReqSchema.parse(data)))
  ),
  deleteTag: createMutationWithParamsFactory<{ id: string }, Error, { id: string }, OrganizationScope>(
    (api, { id }, { organizationId }) => api.delete<{ id: string }>(`${base(organizationId)}/tags/${id}`)
  )
}

// ==================== 上传 ====================

/**
 * 浏览器的 File / Blob、React Native 的 Blob 都满足这个形状。
 * `TPart` 是一个分片交给传输函数时的样子：默认是 Blob；移动端整文件单分片上传时是文件本身
 * （交给系统在后台发送，不读进内存）。
 */
export interface UploadSource<TPart = Blob> {
  readonly size: number
  slice(start: number, end: number): TPart
}

export interface UploadProgress {
  uploadId: string
  assetId: string
  uploadedBytes: number
  totalBytes: number
}

/**
 * 把一个分片 PUT 到预签名地址，返回对象存储给出的 ETag。
 * 能知道发送进度的传输函数可以调用 `onProgress`（这个分片已发送的字节数），进度条就不必等整片传完才动。
 */
export type UploadPartTransport<TPart = Blob> = (input: {
  url: string
  body: TPart
  signal?: AbortSignal
  onProgress?: (sentBytes: number) => void
}) => Promise<string>

export interface UploadAssetOptions<TPart = Blob> {
  organizationId: string
  source: UploadSource<TPart>
  /** 新上传时必填；续传时可省略。 */
  request?: Omit<CreateUploadReq, 'sizeBytes'>
  /** 传入上一次中断时拿到的 uploadId 即续传，只补对象存储里缺的分片。 */
  resumeUploadId?: string
  /** 同时上传的分片数，默认 3。 */
  concurrency?: number
  signal?: AbortSignal
  onProgress?: (progress: UploadProgress) => void
  /** 默认用 fetch（只适用于 Blob 分片）；测试、需要上传进度细分或分片不是 Blob 的端要替换。 */
  transport?: UploadPartTransport<TPart>
}

export class UploadPartError extends Error {
  constructor(
    readonly partNumber: number,
    readonly status: number | null,
    readonly uploadId: string
  ) {
    super(`Upload part ${partNumber} failed${status === null ? '' : ` with HTTP ${status}`}`)
    this.name = 'UploadPartError'
  }
}

export const fetchUploadPart: UploadPartTransport = async ({ url, body, signal }) => {
  const response = await fetch(url, { method: 'PUT', body, signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const etag = response.headers.get('etag')
  // 读不到 ETag 说明对象存储的 CORS 没有暴露这个响应头，完成上传时无法核对分片。
  if (!etag) throw new Error('Object storage did not expose the ETag response header')
  return etag
}

/**
 * 分片直传：申请 → 取预签名地址 → 直接 PUT 到对象存储 → 完成。
 * 文件不经过 engine；中断后带上 `resumeUploadId` 再调一次即可续传。
 */
export async function uploadAsset<TPart = Blob>(
  api: ApiClient,
  options: UploadAssetOptions<TPart>
): Promise<CompleteUploadRes> {
  const { organizationId, source, signal, onProgress } = options
  // 没给传输函数时分片就是 Blob（见 UploadAssetOptions.transport）。
  const transport = options.transport ?? (fetchUploadPart as unknown as UploadPartTransport<TPart>)
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 3, 8))
  const uploads = `${base(organizationId)}/uploads`

  let session: UploadSession
  const etags = new Map<number, string>()
  let uploadedBytes = 0
  if (options.resumeUploadId) {
    const status = uploadStatusResSchema.parse(
      await api.get<unknown>(`${uploads}/${options.resumeUploadId}`, { signal })
    )
    session = status
    for (const part of status.uploadedParts) {
      const { start, end } = uploadPartRange(source.size, status.partSize, part.partNumber)
      // 大小对不上的分片（上次传到一半）重新传。
      if (part.sizeBytes !== end - start) continue
      etags.set(part.partNumber, part.etag)
      uploadedBytes += part.sizeBytes
    }
  } else {
    if (!options.request) throw new Error('uploadAsset needs `request` for a new upload')
    const body = createUploadReqSchema.parse({ ...options.request, sizeBytes: source.size })
    session = uploadSessionSchema.parse(await api.post<unknown>(uploads, body, { signal }))
  }

  const { uploadId, assetId, partSize, partCount } = session
  // 正在传的分片各自已发送的字节数；传完后并入 uploadedBytes。
  const inFlight = new Map<number, number>()
  const report = () => {
    let sending = 0
    for (const sent of inFlight.values()) sending += sent
    onProgress?.({ uploadId, assetId, uploadedBytes: uploadedBytes + sending, totalBytes: source.size })
  }
  report()

  const missing: number[] = []
  for (let partNumber = 1; partNumber <= partCount; partNumber++) {
    if (!etags.has(partNumber)) missing.push(partNumber)
  }

  // 预签名地址有时效，按批签发、签完就传，而不是一次签完整个大文件。
  for (let offset = 0; offset < missing.length; offset += UPLOAD_MAX_SIGNED_PARTS) {
    const partNumbers = missing.slice(offset, offset + UPLOAD_MAX_SIGNED_PARTS)
    const { parts } = signUploadPartsResSchema.parse(
      await api.post<unknown>(`${uploads}/${uploadId}/parts`, { partNumbers }, { signal })
    )
    const queue = [...parts]
    const worker = async () => {
      for (let part = queue.shift(); part; part = queue.shift()) {
        signal?.throwIfAborted()
        const { start, end } = uploadPartRange(source.size, partSize, part.partNumber)
        const { partNumber } = part
        try {
          etags.set(
            partNumber,
            await transport({
              url: part.url,
              body: source.slice(start, end),
              signal,
              onProgress: sentBytes => {
                inFlight.set(partNumber, Math.max(0, Math.min(sentBytes, end - start)))
                report()
              }
            })
          )
        } catch (error) {
          inFlight.delete(partNumber)
          report()
          if (signal?.aborted) throw error
          const status = /^HTTP (\d{3})$/.exec(error instanceof Error ? error.message : '')
          throw new UploadPartError(part.partNumber, status ? Number(status[1]) : null, uploadId)
        }
        inFlight.delete(partNumber)
        uploadedBytes += end - start
        report()
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
  }

  const parts = [...etags].sort(([a], [b]) => a - b).map(([partNumber, etag]) => ({ partNumber, etag }))
  return completeUploadResSchema.parse(
    await api.post<unknown>(`${uploads}/${uploadId}/complete`, { parts }, { signal })
  )
}
