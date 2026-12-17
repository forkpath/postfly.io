import type { ReactNode } from 'react'
import type { UploadCandidate, UploadDestination, UploadQueue } from '@libs/api-client'

import { createContext, useCallback, useContext, useMemo, useState } from 'react'

import { rejectUpload, useApiClient, useUploadQueue } from '@libs/api-client'

export type { UploadDestination, UploadItem } from '@libs/api-client'

/** 一次从文件夹里最多收集这么多文件，避免误拖整个磁盘。 */
export const UPLOAD_BATCH_MAX_FILES = 2000

/** 多个文件一起添加时，先停在这里等用户确认入库的项目和标签。 */
export interface PendingUpload {
  /** 可以上传的文件。 */
  files: File[]
  /** 因为格式不支持或超过大小上限而不会上传的个数。 */
  rejected: number
}

interface UploadsValue extends Omit<UploadQueue, 'start'> {
  /** 立即开始上传这些文件。 */
  start(files: Iterable<File>, destination?: UploadDestination): void
  /**
   * 用户选了或拖入了一批文件：只有一个就直接上传，多个则先进入 pending，
   * 等界面确认入库的项目和标签后再开始。
   */
  add(files: File[]): void
  pending: PendingUpload | null
  confirmPending(destination: UploadDestination): void
  cancelPending(): void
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

/** 系统自己放进文件夹的文件，整个文件夹上传时不算用户的内容。 */
export function isSystemFile(name: string): boolean {
  return name.startsWith('.') || name === 'Thumbs.db' || name === 'desktop.ini'
}

interface Entry {
  isFile: boolean
  isDirectory: boolean
  name: string
  file?(resolve: (file: File) => void, reject: (error: unknown) => void): void
  createReader?(): { readEntries(resolve: (entries: Entry[]) => void, reject: (error: unknown) => void): void }
}

async function walk(entry: Entry, out: File[], limit: number, top: boolean): Promise<void> {
  if (out.length >= limit) return
  if (entry.isFile) {
    // 直接拖入的文件照常上传；文件夹里的系统文件跳过。
    if (!top && isSystemFile(entry.name)) return
    const file = await new Promise<File | null>(resolve => {
      if (!entry.file) return resolve(null)
      entry.file(resolve, () => resolve(null))
    })
    if (file) out.push(file)
    return
  }
  if (!entry.isDirectory || !entry.createReader || (!top && entry.name.startsWith('.'))) return
  const reader = entry.createReader()
  // readEntries 每次只给一批，读到空为止。
  for (;;) {
    const batch = await new Promise<Entry[]>(resolve => reader.readEntries(resolve, () => resolve([])))
    if (batch.length === 0) break
    for (const child of batch.sort((a, b) => a.name.localeCompare(b.name))) await walk(child, out, limit, false)
  }
}

/**
 * 取出一次拖放里的全部文件，文件夹会递归展开。条目必须在 drop 事件里同步取出，
 * 所以这个函数要在事件处理函数里直接调用（不要先 await 别的东西）。
 */
export async function droppedFiles(
  dataTransfer: Pick<DataTransfer, 'files' | 'items'>,
  limit = UPLOAD_BATCH_MAX_FILES
): Promise<File[]> {
  const plain = Array.from(dataTransfer.files)
  const entries = Array.from(dataTransfer.items ?? [], item => {
    const read = (item as { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry
    return item.kind === 'file' && read ? read.call(item) : null
  })
  if (!entries.some(entry => entry?.isDirectory)) return plain.slice(0, limit)
  const out: File[] = []
  for (const entry of entries) if (entry) await walk(entry, out, limit, true)
  return out
}

/** 文件夹选择框给出的文件：去掉系统文件和隐藏文件夹里的内容。 */
export function pickedFolderFiles(files: Iterable<File>, limit = UPLOAD_BATCH_MAX_FILES): File[] {
  return Array.from(files)
    .filter(file => {
      const path = (file as { webkitRelativePath?: string }).webkitRelativePath || file.name
      return !path.split('/').some((segment, index) => index > 0 && isSystemFile(segment))
    })
    .slice(0, limit)
}

export function UploadsProvider({ organizationId, children }: { organizationId: string; children: ReactNode }) {
  const api = useApiClient()
  const queue = useUploadQueue(api, organizationId)
  const { start: startCandidates } = queue
  const [pending, setPending] = useState<PendingUpload | null>(null)

  const start = useCallback(
    (files: Iterable<File>, destination?: UploadDestination) => {
      startCandidates(Array.from(files, toCandidate), destination)
    },
    [startCandidates]
  )
  const add = useCallback(
    (files: File[]) => {
      if (files.length === 0) return
      if (files.length === 1) return start(files)
      const accepted = files.filter(file => rejectUpload(toCandidate(file)) === null)
      setPending({ files: accepted, rejected: files.length - accepted.length })
    },
    [start]
  )
  const confirmPending = useCallback(
    (destination: UploadDestination) => {
      if (pending) start(pending.files, destination)
      setPending(null)
    },
    [pending, start]
  )
  const cancelPending = useCallback(() => setPending(null), [])

  const value = useMemo<UploadsValue>(
    () => ({ ...queue, start, add, pending, confirmPending, cancelPending }),
    [queue, start, add, pending, confirmPending, cancelPending]
  )

  return <UploadsContext.Provider value={value}>{children}</UploadsContext.Provider>
}

export function useUploads(): UploadsValue {
  const value = useContext(UploadsContext)
  if (!value) throw new Error('useUploads must be used inside ProductShell')
  return value
}
