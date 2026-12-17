import type { ApiClient } from '../lib/client'
import type { UploadSource } from './content'

import { useCallback, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { assetTypeFromMime, UPLOAD_MAX_FILE_SIZE } from '@libs/asset-contract'

import { contentKeys, uploadAsset, UploadPartError } from './content'

export type UploadState = 'uploading' | 'done' | 'failed' | 'rejected'
export type UploadRejection = 'unsupported' | 'tooLarge'

/** 一个待上传的文件。Web 直接给 File；移动端相册只有 uri，用 open 延迟取出 Blob。 */
export interface UploadCandidate {
  name: string
  mime: string
  size: number
  open(): UploadSource | Promise<UploadSource>
}

export interface UploadItem {
  key: string
  name: string
  state: UploadState
  /** 0–100 */
  percent: number
  rejection?: UploadRejection
  /** 失败后可以续传时保留，重试只补缺的分片。 */
  resumeUploadId?: string
}

export interface UploadQueue {
  items: UploadItem[]
  active: number
  start(candidates: Iterable<UploadCandidate>): void
  retry(key: string): void
  dismiss(key: string): void
}

/** 本地就能判断出的拒绝原因；通过后服务端还会再校验一次。 */
export function rejectUpload(file: Pick<UploadCandidate, 'mime' | 'size'>): UploadRejection | null {
  if (assetTypeFromMime(file.mime) === null) return 'unsupported'
  if (file.size > UPLOAD_MAX_FILE_SIZE || file.size <= 0) return 'tooLarge'
  return null
}

/**
 * 各端共用的上传队列：逐个文件走分片直传，暴露进度、失败后续传和移除。
 * 上传完成后让该工作区的资产列表失效，Library 随即刷新。
 */
export function useUploadQueue(api: ApiClient, organizationId: string): UploadQueue {
  const queryClient = useQueryClient()
  const [items, setItems] = useState<UploadItem[]>([])
  const candidates = useRef(new Map<string, UploadCandidate>())
  const sequence = useRef(0)

  const patch = useCallback((key: string, value: Partial<UploadItem>) => {
    setItems(current => current.map(item => (item.key === key ? { ...item, ...value } : item)))
  }, [])

  const run = useCallback(
    async (key: string, candidate: UploadCandidate, resumeUploadId?: string) => {
      patch(key, { state: 'uploading' })
      try {
        await uploadAsset(api, {
          organizationId,
          source: await candidate.open(),
          resumeUploadId,
          request: { filename: candidate.name, mime: candidate.mime },
          onProgress: progress =>
            patch(key, {
              resumeUploadId: progress.uploadId,
              percent: Math.floor((progress.uploadedBytes / progress.totalBytes) * 100)
            })
        })
        candidates.current.delete(key)
        patch(key, { state: 'done', percent: 100 })
        await queryClient.invalidateQueries({ queryKey: contentKeys.assets(organizationId) })
      } catch (error) {
        patch(key, {
          state: 'failed',
          ...(error instanceof UploadPartError ? { resumeUploadId: error.uploadId } : {})
        })
      }
    },
    [api, organizationId, patch, queryClient]
  )

  const start = useCallback(
    (selected: Iterable<UploadCandidate>) => {
      for (const candidate of selected) {
        const key = `upload-${++sequence.current}`
        const rejection = rejectUpload(candidate)
        if (rejection) {
          setItems(current => [...current, { key, name: candidate.name, state: 'rejected', percent: 0, rejection }])
          continue
        }
        candidates.current.set(key, candidate)
        setItems(current => [...current, { key, name: candidate.name, state: 'uploading', percent: 0 }])
        void run(key, candidate)
      }
    },
    [run]
  )

  const retry = useCallback(
    (key: string) => {
      const candidate = candidates.current.get(key)
      const item = items.find(entry => entry.key === key)
      if (candidate && item) void run(key, candidate, item.resumeUploadId)
    },
    [items, run]
  )

  const dismiss = useCallback((key: string) => {
    candidates.current.delete(key)
    setItems(current => current.filter(item => item.key !== key))
  }, [])

  return useMemo<UploadQueue>(
    () => ({ items, active: items.filter(item => item.state === 'uploading').length, start, retry, dismiss }),
    [dismiss, items, retry, start]
  )
}
