import type { ApiClient } from '../lib/client'
import type { UploadPartTransport } from './content'
import type { PendingUpload, UploadCandidate, UploadDestination, UploadItem, UploadNetwork } from './upload-scheduler'

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { contentKeys, uploadAsset } from './content'
import { UploadScheduler } from './upload-scheduler'

export interface UploadQueue {
  items: UploadItem[]
  /** 还没结束的文件数：排队、上传中、等待重试。 */
  active: number
  /** 开始上传一批文件，可指定入库的项目与标签；返回被本地拒绝的个数。 */
  start(candidates: Iterable<UploadCandidate>, destination?: UploadDestination): number
  retry(key: string): void
  /** 移除一个条目；还没传完的会被取消。 */
  dismiss(key: string): void
  /** 移除所有已经结束的条目。 */
  clearFinished(): void
}

/** 浏览器的在线状态；没有 window 事件的环境（React Native、服务端渲染）当作一直在线。 */
export function browserNetwork(): UploadNetwork | undefined {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
  return {
    isOnline: () => window.navigator?.onLine !== false,
    subscribe: listener => {
      window.addEventListener('online', listener)
      return () => window.removeEventListener('online', listener)
    }
  }
}

const NO_ITEMS: UploadItem[] = []
const noItems = () => NO_ITEMS
const subscribeToNothing = () => () => undefined

/**
 * 把还没传完的上传记在应用重启后还在的地方（移动端：本机存储）。
 * 应用被系统结束后再打开，队列从这里取回它们接着传。
 */
export interface UploadJournal {
  /** 这个工作区上次没传完的上传。 */
  load(organizationId: string): Promise<PendingUpload[]>
  started(organizationId: string, upload: PendingUpload): void
  ended(organizationId: string, uploadId: string): void
}

export interface UploadQueueOptions {
  /**
   * 怎样把一个分片送到对象存储。默认用 fetch 发 Blob；移动端换成「把文件交给系统发送」，
   * 这时候选文件的 `open()` 给出的分片必须是这个函数认得的样子。
   */
  transport?: UploadPartTransport<unknown>
  /** 整个文件作为一个分片上传（移动端后台上传用）。默认按 8 MiB 分片。 */
  singlePart?: boolean
  /** 记下没传完的上传，下次打开接着传。不给就不记（Web、桌面：页面关了文件句柄也没了）。 */
  journal?: UploadJournal
}

/**
 * 建一个接好接口、传输方式和续传记录的调度器。返回的 `dispose` 取消还在进行的上传；
 * 续传记录留着，下一个调度器（下次打开应用）接着传。
 */
export function createUploadQueueScheduler(
  api: ApiClient,
  organizationId: string,
  { options, onDone }: { options?: UploadQueueOptions; onDone?: () => void } = {}
): { scheduler: UploadScheduler; dispose(): void } {
  const journal = options?.journal
  let disposed = false
  const scheduler = new UploadScheduler({
    network: browserNetwork(),
    onDone,
    onSessionStart: upload => journal?.started(organizationId, upload),
    onSessionEnd: uploadId => journal?.ended(organizationId, uploadId),
    upload: async ({ candidate, destination, resumeUploadId, signal, onProgress }) =>
      uploadAsset<unknown>(api, {
        organizationId,
        source: await candidate.open(),
        resumeUploadId,
        signal,
        transport: options?.transport,
        request: {
          filename: candidate.name,
          mime: candidate.mime,
          ...(candidate.source ? { source: candidate.source } : {}),
          ...(options?.singlePart ? { singlePart: true } : {}),
          ...(destination.projectId ? { projectId: destination.projectId } : {}),
          ...(destination.tagIds?.length ? { tagIds: destination.tagIds } : {})
        },
        onProgress
      })
  })
  // 取不回来（存储读失败）就当没有：不影响新的上传。
  void journal?.load(organizationId).then(
    pending => {
      if (!disposed) scheduler.resume(pending)
    },
    () => undefined
  )
  return {
    scheduler,
    dispose: () => {
      disposed = true
      scheduler.dispose()
    }
  }
}

/**
 * 各端共用的上传队列：分片直传，最多同时传 3 个文件，出错或断网后自动续传。
 * 每传完一个文件就让该工作区的资产列表失效，Library 随即刷新。
 * `options` 在调用方要保持同一个对象（放在模块顶层），否则每次渲染都会重建队列。
 */
export function useUploadQueue(api: ApiClient, organizationId: string, options?: UploadQueueOptions): UploadQueue {
  const queryClient = useQueryClient()
  // 调度器跟着 effect 走：卸载、换工作区时取消还在进行的上传，下一次挂载拿到全新的一个。
  // 不能放在 useMemo 里再由 effect 销毁：开发模式（StrictMode）会把 effect 清理后重跑一遍，
  // 那样留下的是一个已经销毁、永远不会开始上传的调度器。
  const [scheduler, setScheduler] = useState<UploadScheduler | null>(null)
  useEffect(() => {
    const { scheduler: created, dispose } = createUploadQueueScheduler(api, organizationId, {
      options,
      // 多了一个资产，占用的空间也变了。
      onDone: () => {
        void queryClient.invalidateQueries({ queryKey: contentKeys.assets(organizationId) })
        void queryClient.invalidateQueries({ queryKey: contentKeys.usage(organizationId) })
      }
    })
    setScheduler(created)
    return () => {
      dispose()
      setScheduler(current => (current === created ? null : current))
    }
  }, [api, organizationId, options, queryClient])

  const items = useSyncExternalStore(
    scheduler?.subscribe ?? subscribeToNothing,
    scheduler?.getSnapshot ?? noItems,
    noItems
  )
  const start = useCallback(
    (candidates: Iterable<UploadCandidate>, destination?: UploadDestination) =>
      scheduler?.start(candidates, destination) ?? 0,
    [scheduler]
  )
  const retry = useCallback((key: string) => scheduler?.retry(key), [scheduler])
  const dismiss = useCallback((key: string) => scheduler?.dismiss(key), [scheduler])
  const clearFinished = useCallback(() => scheduler?.clearFinished(), [scheduler])

  return useMemo<UploadQueue>(
    () => ({
      items,
      active: items.filter(item => item.state === 'queued' || item.state === 'uploading' || item.state === 'waiting')
        .length,
      start,
      retry,
      dismiss,
      clearFinished
    }),
    [clearFinished, dismiss, items, retry, start]
  )
}
