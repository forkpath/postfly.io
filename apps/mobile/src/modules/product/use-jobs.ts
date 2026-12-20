import type { Job } from '@libs/asset-contract'

import { useQuery } from '@tanstack/react-query'

import { contentQueries } from '@libs/api-client'

import { api } from '~/lib/api'

import { useProduct } from './product-provider'

/** 有任务在跑、或正在上传（传完才会出现处理任务）时的取数间隔。 */
export const JOBS_POLL_MS = 3000
/** 没有任务在跑时的取数间隔：只为了发现在别的端发起的任务。 */
export const JOBS_IDLE_POLL_MS = 30_000
/** 取最近多少个任务。 */
export const JOBS_LIMIT = 30

const IN_PROGRESS: ReadonlyArray<Job['status']> = ['queued', 'running']

export function isInProgress(job: Pick<Job, 'status'>): boolean {
  return IN_PROGRESS.includes(job.status)
}

/** 当前工作区最近的处理任务（Home 和 Activity 共用同一份缓存）。 */
export function useJobs() {
  const { organizationId, uploads } = useProduct()
  const uploading = uploads.items.some(item => item.state === 'uploading' || item.state === 'queued')
  return useQuery({
    ...contentQueries.jobs(api, { organizationId, limit: JOBS_LIMIT }),
    refetchInterval: query =>
      uploading || (query.state.data?.items.some(isInProgress) ?? false) ? JOBS_POLL_MS : JOBS_IDLE_POLL_MS
  })
}
