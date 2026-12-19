import Constants from 'expo-constants'
import { getLocales } from 'expo-localization'
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'

import { contentRequests } from '@libs/api-client'
import { logger } from '@libs/common'

import { api } from '~/lib/api'

/**
 * 推送在这台手机上的状态：
 * - `on`：已允许，服务端也知道这台手机；
 * - `off`：还没问过用户，可以直接弹系统的询问；
 * - `blocked`：用户拒绝过，只能去系统设置里打开；
 * - `unavailable`：这台设备拿不到推送地址（模拟器、没有 Google 服务的 Android、还没配置推送凭据的构建）。
 */
export type PushStatus = 'on' | 'off' | 'blocked' | 'unavailable'

/** 点开一条推送后该去哪：服务端放在推送里的内容（见 worker 的 job-finished.handler）。 */
export interface PushTarget {
  notificationId?: string
  organizationId?: string
  assetId?: string
  kind?: string
}

const ANDROID_CHANNEL = 'default'

/** 这台手机登记到服务端的推送地址；退出登录时用它注销。 */
let registered: string | null = null

const text = (value: unknown) => (typeof value === 'string' && value.length > 0 ? value : undefined)

export function pushTarget(data: unknown): PushTarget {
  const fields = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  return {
    notificationId: text(fields['notificationId']),
    organizationId: text(fields['organizationId']),
    assetId: text(fields['assetId']),
    kind: text(fields['kind'])
  }
}

/** 应用开着时收到推送也显示横幅：用户可能正在别的页面等一条链接处理完。 */
export function showPushesWhileOpen(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false
    })
  })
}

async function address(): Promise<string | null> {
  try {
    if (Platform.OS === 'android') {
      // Android 8 起通知必须属于一个渠道；名字会显示在系统的通知设置里。
      await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL, {
        name: 'Postfly',
        importance: Notifications.AndroidImportance.DEFAULT
      })
    }
    const projectId = text(Constants.expoConfig?.extra?.['eas']?.projectId)
    const token = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)
    return text(token.data) ?? null
  } catch (error) {
    // 模拟器、没有 Google 服务的手机、没配推送凭据的构建都会走到这里：不算故障。
    logger.info('Push address is not available on this device', error)
    return null
  }
}

/**
 * 让这台手机能收到推送。`ask` 为 false 时只在用户已经允许过的情况下登记（每次启动都做一遍，
 * 让服务端的记录跟着当前登录的人和语言走），不会弹出系统询问。
 */
export async function enablePush(options: { ask: boolean }): Promise<PushStatus> {
  try {
    let permission = await Notifications.getPermissionsAsync()
    if (!permission.granted) {
      if (!permission.canAskAgain) return 'blocked'
      if (!options.ask) return 'off'
      permission = await Notifications.requestPermissionsAsync()
      if (!permission.granted) return permission.canAskAgain ? 'off' : 'blocked'
    }
    const token = await address()
    if (!token) return 'unavailable'
    await contentRequests.registerPushDevice(api, {
      token,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      ...(text(getLocales()[0]?.languageTag) ? { locale: getLocales()[0]?.languageTag } : {})
    })
    registered = token
    return 'on'
  } catch (error) {
    logger.error('Failed to register this phone for pushes', error)
    return 'unavailable'
  }
}

/** 只读状态，不弹询问、不联网。 */
export async function pushStatus(): Promise<PushStatus> {
  try {
    const permission = await Notifications.getPermissionsAsync()
    if (permission.granted) return registered ? 'on' : 'unavailable'
    return permission.canAskAgain ? 'off' : 'blocked'
  } catch (error) {
    logger.error('Failed to read the notification permission', error)
    return 'unavailable'
  }
}

/** 退出登录前调用：服务端不再向这台手机推送上一个人的通知。失败不拦着退出。 */
export async function disablePush(): Promise<void> {
  const token = registered
  if (!token) return
  registered = null
  try {
    await contentRequests.removePushDevice(api, token)
  } catch (error) {
    logger.error('Failed to stop pushes to this phone', error)
  }
}
