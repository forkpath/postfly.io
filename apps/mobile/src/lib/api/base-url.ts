import Constants from 'expo-constants'

import { mobileEnv } from '~/lib/env'

function normalizeOrigin(url: string): string {
  const trimmed = url.trim().replace(/\/$/, '')
  return trimmed.replace(/\/api\/v1$/, '')
}

export const getBaseUrl = () => {
  if (__DEV__) {
    const debuggerHost = Constants.expoConfig?.hostUri
    const localhost = debuggerHost?.split(':')[0]
    if (localhost) {
      return normalizeOrigin(`http://${localhost}:8000`)
    }
  }
  return normalizeOrigin(mobileEnv.apiBaseUrl)
}

/** Engine REST 前缀（Nest `globalPrefix` = api/v1） */
export const getApiBaseUrl = () => `${getBaseUrl()}/api/v1`
