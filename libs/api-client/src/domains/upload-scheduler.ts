import type { UploadSource } from './content'
import type { AssetSource } from '@libs/asset-contract'

import { ApiError } from '@libs/api-core'
import { assetTypeFromMime, UPLOAD_MAX_FILE_SIZE } from '@libs/asset-contract'

import { UploadPartError } from './content'

/**
 * queued：排队等空位；uploading：正在传；waiting：出错后等待自动重试，或等网络恢复；
 * done / failed / rejected 是终态，failed 可以手动重试。
 */
export type UploadState = 'queued' | 'uploading' | 'waiting' | 'done' | 'failed' | 'rejected'
export type UploadRejection = 'unsupported' | 'tooLarge'

/**
 * 一个待上传的文件。Web 直接给 File（分片是 Blob）；移动端给的是磁盘上的文件，
 * 分片的样子由该端的传输函数决定（见 useUploadQueue 的 `transport`）。
 */
export interface UploadCandidate {
  name: string
  mime: string
  size: number
  /** 资产从哪里来；不给时按手动上传入库。手机上拍摄、录制的给 `capture`。 */
  source?: AssetSource
  open(): UploadSource<unknown> | Promise<UploadSource<unknown>>
}

/** 这一批文件入库时归入的项目和带上的标签。 */
export interface UploadDestination {
  projectId?: string | null
  tagIds?: string[]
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

/** 本地就能判断出的拒绝原因；通过后服务端还会再校验一次。 */
export function rejectUpload(file: Pick<UploadCandidate, 'mime' | 'size'>): UploadRejection | null {
  if (assetTypeFromMime(file.mime) === null) return 'unsupported'
  if (file.size > UPLOAD_MAX_FILE_SIZE || file.size <= 0) return 'tooLarge'
  return null
}

export interface UploadJob {
  candidate: UploadCandidate
  destination: UploadDestination
  resumeUploadId?: string
  signal: AbortSignal
  onProgress(progress: { uploadId: string; uploadedBytes: number; totalBytes: number }): void
}

/** 网络是否在线，以及恢复在线时的通知；没有这类 API 的环境（React Native）当作一直在线。 */
export interface UploadNetwork {
  isOnline(): boolean
  /** 网络恢复时调用 listener；返回取消订阅的函数。 */
  subscribe(listener: () => void): () => void
}

/** 一次已经在服务端开了头、还没结束的上传。记下来就能在应用重启后接着传。 */
export interface PendingUpload {
  uploadId: string
  candidate: UploadCandidate
  destination: UploadDestination
}

export interface UploadSchedulerOptions {
  /** 传一个文件直到入库；抛错表示这一次没传完。 */
  upload(job: UploadJob): Promise<unknown>
  /** 一个文件在服务端开始了一次上传（拿到了 uploadId）。接着传同一次上传时不会再调用。 */
  onSessionStart?(upload: PendingUpload): void
  /**
   * 这次上传不会再被接着传了：已入库、被用户移除、被服务端拒绝，或会话失效后改为从头重传。
   * 自动重试用完而停在 failed 的不算，它还能手动重试。调度器被销毁（退出、切换工作区）时也不调用。
   */
  onSessionEnd?(uploadId: string): void
  /** 每传完一个文件调用一次。 */
  onDone?(): void
  /** 同时上传的文件数。 */
  concurrency?: number
  /** 第 n 次自动重试前等待的时间；用完之后停在 failed，等用户手动重试。 */
  retryDelaysMs?: readonly number[]
  network?: UploadNetwork
  /** 定时器，测试里替换。返回取消函数。 */
  schedule?(callback: () => void, delayMs: number): () => void
}

export const UPLOAD_FILE_CONCURRENCY = 3
export const UPLOAD_RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000, 15_000, 30_000, 60_000]

const ALWAYS_ONLINE: UploadNetwork = { isOnline: () => true, subscribe: () => () => undefined }

const defaultSchedule = (callback: () => void, delayMs: number) => {
  const timer = setTimeout(callback, delayMs)
  return () => clearTimeout(timer)
}

type Failure = 'retry' | 'restart' | 'give-up'

/**
 * 出错后怎么办。分片失败（断网、签名过期、对象存储抖动）和网络错误值得再试；
 * 接口明确拒绝（4xx）再试也没用，但续传时会话已不存在（404 / 410）可以从头重新上传。
 */
export function classifyUploadFailure(error: unknown, resuming: boolean): Failure {
  if (error instanceof UploadPartError) return 'retry'
  if (error instanceof ApiError && error.status !== undefined && error.status >= 400 && error.status < 500) {
    if (error.status === 408 || error.status === 429) return 'retry'
    if (resuming && (error.status === 404 || error.status === 410)) return 'restart'
    return 'give-up'
  }
  // 数据不符合约定（ZodError）说明两端版本不一致，重试不会变好。
  if (error instanceof Error && error.name === 'ZodError') return 'give-up'
  return 'retry'
}

interface Entry {
  item: UploadItem
  candidate: UploadCandidate
  destination: UploadDestination
  /** 已经自动重试的次数。 */
  attempts: number
  controller?: AbortController
  cancelTimer?: () => void
}

/**
 * 各端共用的上传调度：限制同时上传的文件数，其余排队；出错后按间隔自动续传，
 * 断网时暂停、恢复后接着传，已经传完的分片不重传。与界面框架无关，状态通过 subscribe 订阅。
 */
export class UploadScheduler {
  private readonly entries = new Map<string, Entry>()
  private readonly listeners = new Set<() => void>()
  private readonly concurrency: number
  private readonly delays: readonly number[]
  private readonly network: UploadNetwork
  private readonly schedule: (callback: () => void, delayMs: number) => () => void
  private readonly unsubscribeNetwork: () => void
  private snapshot: UploadItem[] = []
  private sequence = 0
  private running = 0
  private disposed = false

  constructor(private readonly options: UploadSchedulerOptions) {
    this.concurrency = Math.max(1, options.concurrency ?? UPLOAD_FILE_CONCURRENCY)
    this.delays = options.retryDelaysMs ?? UPLOAD_RETRY_DELAYS_MS
    this.network = options.network ?? ALWAYS_ONLINE
    this.schedule = options.schedule ?? defaultSchedule
    this.unsubscribeNetwork = this.network.subscribe(() => this.resumeAfterOutage())
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** 同一份数组直到状态变化才换新的，可以直接给 useSyncExternalStore。 */
  getSnapshot = (): UploadItem[] => this.snapshot

  /** 返回被本地拒绝的个数（格式不支持或超过大小上限），这些文件不会上传。 */
  start(candidates: Iterable<UploadCandidate>, destination: UploadDestination = {}): number {
    let rejected = 0
    for (const candidate of candidates) {
      const key = `upload-${++this.sequence}`
      const rejection = rejectUpload(candidate)
      if (rejection) rejected += 1
      this.entries.set(key, {
        item: rejection
          ? { key, name: candidate.name, state: 'rejected', percent: 0, rejection }
          : { key, name: candidate.name, state: 'queued', percent: 0 },
        candidate,
        destination,
        attempts: 0
      })
    }
    this.publish()
    this.pump()
    return rejected
  }

  /** 接着传上次没传完的文件（应用重启后）。只补对象存储里缺的分片；都传完了就直接入库。 */
  resume(uploads: Iterable<PendingUpload>): void {
    for (const { uploadId, candidate, destination } of uploads) {
      const key = `upload-${++this.sequence}`
      this.entries.set(key, {
        item: { key, name: candidate.name, state: 'queued', percent: 0, resumeUploadId: uploadId },
        candidate,
        destination,
        attempts: 0
      })
    }
    this.publish()
    this.pump()
  }

  /** 手动重试一个失败的文件；自动重试的次数重新计。 */
  retry(key: string): void {
    const entry = this.entries.get(key)
    if (!entry || entry.item.state !== 'failed') return
    entry.attempts = 0
    this.patch(entry, { state: 'queued' })
    this.pump()
  }

  /** 从列表移除；还在传或排队的文件会被取消。 */
  dismiss(key: string): void {
    const entry = this.entries.get(key)
    if (!entry) return
    entry.cancelTimer?.()
    entry.controller?.abort()
    this.entries.delete(key)
    if (entry.item.state !== 'done') this.endSession(entry.item.resumeUploadId)
    this.publish()
  }

  /** 移除所有已经结束的条目（完成、失败、被拒绝）。 */
  clearFinished(): void {
    for (const [key, entry] of this.entries) {
      if (entry.item.state === 'done' || entry.item.state === 'failed' || entry.item.state === 'rejected') {
        this.entries.delete(key)
        if (entry.item.state === 'failed') this.endSession(entry.item.resumeUploadId)
      }
    }
    this.publish()
  }

  dispose(): void {
    this.disposed = true
    this.unsubscribeNetwork()
    for (const entry of this.entries.values()) {
      entry.cancelTimer?.()
      entry.controller?.abort()
    }
    this.entries.clear()
    this.listeners.clear()
  }

  private endSession(uploadId: string | undefined): void {
    if (uploadId !== undefined) this.options.onSessionEnd?.(uploadId)
  }

  private publish(): void {
    this.snapshot = Array.from(this.entries.values(), entry => entry.item)
    for (const listener of this.listeners) listener()
  }

  private patch(entry: Entry, value: Partial<UploadItem>): void {
    if (!this.entries.has(entry.item.key)) return
    entry.item = { ...entry.item, ...value }
    this.publish()
  }

  private pump(): void {
    if (this.disposed || !this.network.isOnline()) return
    for (const entry of this.entries.values()) {
      if (this.running >= this.concurrency) return
      if (entry.item.state === 'queued') void this.run(entry)
    }
  }

  /** 网络恢复：等待重试的文件不必等完剩下的间隔，立即接着传。 */
  private resumeAfterOutage(): void {
    if (this.disposed) return
    for (const entry of this.entries.values()) {
      if (entry.item.state !== 'waiting') continue
      entry.cancelTimer?.()
      entry.cancelTimer = undefined
      this.patch(entry, { state: 'queued' })
    }
    this.pump()
  }

  private async run(entry: Entry): Promise<void> {
    const controller = new AbortController()
    entry.controller = controller
    this.running += 1
    this.patch(entry, { state: 'uploading' })
    try {
      await this.options.upload({
        candidate: entry.candidate,
        destination: entry.destination,
        resumeUploadId: entry.item.resumeUploadId,
        signal: controller.signal,
        onProgress: progress => {
          if (progress.uploadId !== entry.item.resumeUploadId && this.entries.has(entry.item.key)) {
            this.options.onSessionStart?.({
              uploadId: progress.uploadId,
              candidate: entry.candidate,
              destination: entry.destination
            })
          }
          this.patch(entry, {
            resumeUploadId: progress.uploadId,
            percent: progress.totalBytes > 0 ? Math.floor((progress.uploadedBytes / progress.totalBytes) * 100) : 0
          })
        }
      })
      this.endSession(entry.item.resumeUploadId)
      this.patch(entry, { state: 'done', percent: 100 })
      this.options.onDone?.()
    } catch (error) {
      if (!controller.signal.aborted) this.failed(entry, error)
    } finally {
      entry.controller = undefined
      this.running -= 1
      this.pump()
    }
  }

  private failed(entry: Entry, error: unknown): void {
    const resumeUploadId = error instanceof UploadPartError ? error.uploadId : entry.item.resumeUploadId
    const outcome = classifyUploadFailure(error, resumeUploadId !== undefined)
    // 被拒绝、或会话已失效要从头传：这一次上传到此为止。
    if (outcome !== 'retry') this.endSession(resumeUploadId)
    const next: Partial<UploadItem> =
      outcome === 'restart' ? { resumeUploadId: undefined, percent: 0 } : { resumeUploadId }
    // 断网导致的失败不消耗重试次数：等网络恢复再传。
    if (outcome !== 'give-up' && !this.network.isOnline()) {
      this.patch(entry, { ...next, state: 'waiting' })
      return
    }
    const delay = this.delays[entry.attempts]
    if (outcome === 'give-up' || delay === undefined) {
      this.patch(entry, { ...next, state: 'failed' })
      return
    }
    entry.attempts += 1
    this.patch(entry, { ...next, state: 'waiting' })
    entry.cancelTimer = this.schedule(() => {
      entry.cancelTimer = undefined
      if (entry.item.state !== 'waiting') return
      this.patch(entry, { state: 'queued' })
      this.pump()
    }, delay)
  }
}
