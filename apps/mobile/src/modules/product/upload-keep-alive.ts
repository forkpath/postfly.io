import type { UploadItem } from '@libs/api-client'

import { useEffect } from 'react'

import { requireOptionalNativeModule } from 'expo'

import { useTranslation } from '@libs/i18n'

interface UploadKeepAliveModule {
  /** 显示（或更新）上传中的常驻通知；系统不允许启动时返回 false。 */
  show(channelName: string, title: string, text: string, percent: number): boolean
  hide(): void
}

// 只有 Android 有这个模块（apps/mobile/modules/upload-keep-alive）。iOS 由系统的后台传输负责。
const native = requireOptionalNativeModule<UploadKeepAliveModule>('UploadKeepAlive')

export interface KeepAliveState {
  /** 还没结束的文件数。 */
  count: number
  /** 这些文件的平均进度，0–100。 */
  percent: number
}

/** 有文件还在上传（排队、上传中、等待重试）时给出通知要显示的内容；都结束了给 null。 */
export function keepAliveState(items: readonly Pick<UploadItem, 'state' | 'percent'>[]): KeepAliveState | null {
  const active = items.filter(item => item.state === 'queued' || item.state === 'uploading' || item.state === 'waiting')
  if (active.length === 0) return null
  const total = active.reduce((sum, item) => sum + item.percent, 0)
  return { count: active.length, percent: Math.floor(total / active.length) }
}

/**
 * Android：有文件在上传时用一条常驻通知（前台服务）让系统不结束应用，全部结束后撤掉（C-2.3）。
 * 其他平台什么都不做。
 */
export function useUploadKeepAlive(items: readonly UploadItem[]): void {
  const { t } = useTranslation('product')
  const state = keepAliveState(items)
  const count = state?.count ?? 0
  const percent = state?.percent ?? 0

  useEffect(() => {
    if (!native) return
    if (count === 0) {
      native.hide()
      return
    }
    native.show(t('upload.keepAlive.channel'), t('upload.keepAlive.title', { count }), `${percent}%`, percent)
  }, [count, percent, t])

  // 离开登录后的界面（退出登录）时上传被取消，通知也要撤掉。
  useEffect(() => () => native?.hide(), [])
}
