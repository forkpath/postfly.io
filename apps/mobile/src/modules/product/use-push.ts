import type { PushStatus, PushTarget } from './push'

import { useCallback, useEffect, useState } from 'react'

import * as Notifications from 'expo-notifications'
import { AppState } from 'react-native'

import { contentRequests } from '@libs/api-client'
import { logger } from '@libs/common'

import { pathsConfig } from '~/config/paths'
import { api } from '~/lib/api'

import { useProduct } from './product-provider'
import { enablePush, pushStatus, pushTarget, showPushesWhileOpen } from './push'

/** 已经带用户去过的那条推送：重新登录后页面会重新挂载，不能再跳一次。 */
let lastOpened: string | null = null

/**
 * 点开推送后去的页面：任务成功且资产就在当前工作区时打开这个资产，任务失败时打开 Activity，
 * 其余情况（别的工作区、资产不明）回到资产库。
 */
export function pushDestination(target: PushTarget, organizationId: string): string {
  if (target.kind === 'job.succeeded' && target.assetId && target.organizationId === organizationId) {
    return pathsConfig.dashboard.user.asset(target.assetId)
  }
  // 失败的任务去 Activity：那里有原因，可以重试。
  if (target.kind === 'job.failed' && target.organizationId === organizationId) {
    return pathsConfig.dashboard.user.activity
  }
  return pathsConfig.dashboard.user.library
}

/**
 * 登录后的页面挂一次：已经允许推送的手机每次启动都向服务端登记（不弹询问）；用户点开一条推送时，
 * 带去对应的页面并把这条通知标为已读。
 */
export function usePush(open: (path: string) => void) {
  const { organizationId } = useProduct()

  useEffect(() => {
    showPushesWhileOpen()
    void enablePush({ ask: false })
  }, [])

  const response = Notifications.useLastNotificationResponse()
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return
    const id = response.notification.request.identifier
    if (lastOpened === id) return
    lastOpened = id
    const target = pushTarget(response.notification.request.content.data)
    open(pushDestination(target, organizationId))
    if (target.notificationId && target.organizationId) {
      contentRequests
        .markNotificationsRead(api, { organizationId: target.organizationId, ids: [target.notificationId] })
        .catch((error: unknown) => logger.error('Failed to mark the notification read', error))
    }
  }, [open, organizationId, response])
}

/** 设置页用：推送在这台手机上的状态，以及「打开」这个动作。从系统设置回来时重新读一次。 */
export function usePushSetting() {
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [working, setWorking] = useState(false)

  const refresh = useCallback(async () => {
    // 已允许但这次启动还没登记成功（比如当时没网）：趁机再登记一次。
    const current = await pushStatus()
    setStatus(current === 'unavailable' ? await enablePush({ ask: false }) : current)
  }, [])

  useEffect(() => {
    void refresh()
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh()
    })
    return () => subscription.remove()
  }, [refresh])

  const turnOn = useCallback(async () => {
    setWorking(true)
    try {
      setStatus(await enablePush({ ask: true }))
    } finally {
      setWorking(false)
    }
  }, [])

  return { status, working, turnOn }
}
