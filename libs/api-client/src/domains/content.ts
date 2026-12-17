import type { ApiClient } from '../lib/client'
import type {
  Asset,
  AssetDetail,
  CompleteUploadRes,
  CreateProjectReq,
  CreateTagReq,
  CreateUploadReq,
  Job,
  ListAssetsRes,
  ListJobsRes,
  ListProjectsRes,
  ListTagsRes,
  Project,
  Tag,
  UpdateAssetReq,
  UpdateProjectReq,
  UpdateTagReq,
  UploadSession
} from '@libs/asset-contract'

import {
  assetDetailSchema,
  assetSchema,
  completeUploadResSchema,
  createProjectReqSchema,
  createTagReqSchema,
  createUploadReqSchema,
  jobSchema,
  listAssetsResSchema,
  listJobsResSchema,
  listProjectsResSchema,
  listTagsResSchema,
  projectSchema,
  signUploadPartsResSchema,
  tagSchema,
  updateAssetReqSchema,
  updateProjectReqSchema,
  updateTagReqSchema,
  UPLOAD_MAX_SIGNED_PARTS,
  uploadPartRange,
  uploadSessionSchema,
  uploadStatusResSchema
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

export interface AssetListFilter {
  type?: Asset['type']
  projectId?: string
  tagId?: string
  cursor?: string
  limit?: number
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
  jobs: (organizationId: string) => [...contentKeys.organization(organizationId), 'jobs'] as const,
  jobList: (organizationId: string, filter: JobListFilter = {}) =>
    [...contentKeys.jobs(organizationId), 'list', filter] as const,
  job: (organizationId: string, id: string) => [...contentKeys.jobs(organizationId), 'detail', id] as const
} as const

export type ContentKeys = typeof contentKeys

/** 原始请求函数：返回值都经过契约校验，供 query、mutation 和无限滚动复用。 */
export const contentRequests = {
  listAssets: async (api: ApiClient, { organizationId, ...filter }: OrganizationScope & AssetListFilter) =>
    listAssetsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/assets`, { params: filter })),
  getAsset: async (api: ApiClient, { organizationId, id }: OrganizationScope & { id: string }) =>
    assetDetailSchema.parse(await api.get<unknown>(`${base(organizationId)}/assets/${id}`)),
  listProjects: async (api: ApiClient, { organizationId }: OrganizationScope) =>
    listProjectsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/projects`)),
  listTags: async (api: ApiClient, { organizationId }: OrganizationScope) =>
    listTagsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/tags`)),
  listJobs: async (api: ApiClient, { organizationId, ...filter }: OrganizationScope & JobListFilter) =>
    listJobsResSchema.parse(await api.get<unknown>(`${base(organizationId)}/jobs`, { params: filter })),
  getJob: async (api: ApiClient, { organizationId, id }: OrganizationScope & { id: string }) =>
    jobSchema.parse(await api.get<unknown>(`${base(organizationId)}/jobs/${id}`))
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
  jobs: createQueryOptionsWithParams<ListJobsRes, Error, ListJobsRes, OrganizationScope & JobListFilter>(
    (api, { organizationId, ...filter }) => ({
      queryKey: contentKeys.jobList(organizationId, filter),
      queryFn: () => contentRequests.listJobs(api, { organizationId, ...filter })
    })
  ),
  job: createQueryOptionsWithParams<Job, Error, Job, OrganizationScope & { id: string }>((api, params) => ({
    queryKey: contentKeys.job(params.organizationId, params.id),
    queryFn: () => contentRequests.getJob(api, params)
  }))
}

export const contentMutations = {
  updateAsset: createMutationWithParamsFactory<Asset, Error, { id: string } & UpdateAssetReq, OrganizationScope>(
    async (api, { id, ...data }, { organizationId }) =>
      assetSchema.parse(
        await api.patch<unknown>(`${base(organizationId)}/assets/${id}`, updateAssetReqSchema.parse(data))
      )
  ),
  deleteAsset: createMutationWithParamsFactory<{ id: string }, Error, { id: string }, OrganizationScope>(
    (api, { id }, { organizationId }) => api.delete<{ id: string }>(`${base(organizationId)}/assets/${id}`)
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

/** 浏览器的 File / Blob、React Native 的 Blob 都满足这个形状。 */
export interface UploadSource {
  readonly size: number
  slice(start: number, end: number): Blob
}

export interface UploadProgress {
  uploadId: string
  assetId: string
  uploadedBytes: number
  totalBytes: number
}

/** 把一个分片 PUT 到预签名地址，返回对象存储给出的 ETag。 */
export type UploadPartTransport = (input: { url: string; body: Blob; signal?: AbortSignal }) => Promise<string>

export interface UploadAssetOptions {
  organizationId: string
  source: UploadSource
  /** 新上传时必填；续传时可省略。 */
  request?: Omit<CreateUploadReq, 'sizeBytes'>
  /** 传入上一次中断时拿到的 uploadId 即续传，只补对象存储里缺的分片。 */
  resumeUploadId?: string
  /** 同时上传的分片数，默认 3。 */
  concurrency?: number
  signal?: AbortSignal
  onProgress?: (progress: UploadProgress) => void
  /** 默认用 fetch；测试或需要上传进度细分的端可以替换。 */
  transport?: UploadPartTransport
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
export async function uploadAsset(api: ApiClient, options: UploadAssetOptions): Promise<CompleteUploadRes> {
  const { organizationId, source, signal, onProgress } = options
  const transport = options.transport ?? fetchUploadPart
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
  const report = () => onProgress?.({ uploadId, assetId, uploadedBytes, totalBytes: source.size })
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
        try {
          etags.set(part.partNumber, await transport({ url: part.url, body: source.slice(start, end), signal }))
        } catch (error) {
          if (signal?.aborted) throw error
          const status = /^HTTP (\d{3})$/.exec(error instanceof Error ? error.message : '')
          throw new UploadPartError(part.partNumber, status ? Number(status[1]) : null, uploadId)
        }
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
