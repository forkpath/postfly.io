import type { ReactNode } from 'react'

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { contentKeys, uploadAsset, UploadPartError, useApiClient } from '@libs/api-client'
import { assetTypeFromMime, UPLOAD_MAX_FILE_SIZE } from '@libs/asset-contract'

export type UploadState = 'uploading' | 'done' | 'failed' | 'rejected'
export type UploadRejection = 'unsupported' | 'tooLarge'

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

interface UploadsValue {
  items: UploadItem[]
  active: number
  start(files: Iterable<File>): void
  retry(key: string): void
  dismiss(key: string): void
}

const UploadsContext = createContext<UploadsValue | null>(null)

/** 浏览器对 .md 常常给不出 MIME，按扩展名补上。 */
export function uploadMime(file: Pick<File, 'name' | 'type'>): string {
  if (file.type) return file.type
  const extension = file.name.toLowerCase().split('.').pop()
  if (extension === 'md' || extension === 'markdown') return 'text/markdown'
  if (extension === 'txt') return 'text/plain'
  return ''
}

export function rejectUpload(file: Pick<File, 'name' | 'type' | 'size'>): UploadRejection | null {
  if (assetTypeFromMime(uploadMime(file)) === null) return 'unsupported'
  if (file.size > UPLOAD_MAX_FILE_SIZE || file.size <= 0) return 'tooLarge'
  return null
}

export function UploadsProvider({ organizationId, children }: { organizationId: string; children: ReactNode }) {
  const api = useApiClient()
  const queryClient = useQueryClient()
  const [items, setItems] = useState<UploadItem[]>([])
  const files = useRef(new Map<string, File>())
  const sequence = useRef(0)

  const patch = useCallback((key: string, value: Partial<UploadItem>) => {
    setItems(current => current.map(item => (item.key === key ? { ...item, ...value } : item)))
  }, [])

  const run = useCallback(
    async (key: string, file: File, resumeUploadId?: string) => {
      patch(key, { state: 'uploading' })
      try {
        await uploadAsset(api, {
          organizationId,
          source: file,
          resumeUploadId,
          request: { filename: file.name, mime: uploadMime(file) },
          onProgress: progress =>
            patch(key, {
              resumeUploadId: progress.uploadId,
              percent: Math.floor((progress.uploadedBytes / progress.totalBytes) * 100)
            })
        })
        files.current.delete(key)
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
    (selected: Iterable<File>) => {
      for (const file of selected) {
        const key = `upload-${++sequence.current}`
        const rejection = rejectUpload(file)
        if (rejection) {
          setItems(current => [...current, { key, name: file.name, state: 'rejected', percent: 0, rejection }])
          continue
        }
        files.current.set(key, file)
        setItems(current => [...current, { key, name: file.name, state: 'uploading', percent: 0 }])
        void run(key, file)
      }
    },
    [run]
  )

  const retry = useCallback(
    (key: string) => {
      const file = files.current.get(key)
      const item = items.find(candidate => candidate.key === key)
      if (file && item) void run(key, file, item.resumeUploadId)
    },
    [items, run]
  )

  const dismiss = useCallback((key: string) => {
    files.current.delete(key)
    setItems(current => current.filter(item => item.key !== key))
  }, [])

  const value = useMemo<UploadsValue>(
    () => ({ items, active: items.filter(item => item.state === 'uploading').length, start, retry, dismiss }),
    [dismiss, items, retry, start]
  )
  return <UploadsContext.Provider value={value}>{children}</UploadsContext.Provider>
}

export function useUploads(): UploadsValue {
  const value = useContext(UploadsContext)
  if (!value) throw new Error('useUploads must be used inside ProductShell')
  return value
}
