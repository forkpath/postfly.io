import type { ReactNode } from 'react'
import type { UploadCandidate, UploadQueue } from '@libs/api-client'

import { createContext, useCallback, useContext, useMemo } from 'react'

import { useApiClient, useUploadQueue } from '@libs/api-client'

export type { UploadItem } from '@libs/api-client'

interface UploadsValue extends Omit<UploadQueue, 'start'> {
  start(files: Iterable<File>): void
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

function toCandidate(file: File): UploadCandidate {
  return { name: file.name, mime: uploadMime(file), size: file.size, open: () => file }
}

export function UploadsProvider({ organizationId, children }: { organizationId: string; children: ReactNode }) {
  const api = useApiClient()
  const queue = useUploadQueue(api, organizationId)
  const { start: startCandidates } = queue

  const start = useCallback(
    (files: Iterable<File>) => startCandidates(Array.from(files, toCandidate)),
    [startCandidates]
  )
  const value = useMemo<UploadsValue>(() => ({ ...queue, start }), [queue, start])

  return <UploadsContext.Provider value={value}>{children}</UploadsContext.Provider>
}

export function useUploads(): UploadsValue {
  const value = useContext(UploadsContext)
  if (!value) throw new Error('useUploads must be used inside ProductShell')
  return value
}
