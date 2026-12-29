import Constants from 'expo-constants'

import { mobileEnv } from '~/lib/env'

function normalizeOrigin(url: string): string {
  const trimmed = url.trim().replace(/\/$/, '')
  return trimmed.replace(/\/api\/v1$/, '')
}

const LOCAL_ORIGIN = /^(https?):\/\/(localhost|127\.0\.0\.1)(?::(\d+))?$/

/**
 * 开发构建里 `localhost` 指的是手机自己，所以把它换成 Metro 所在的那台电脑：本机起的 Engine
 * 不用改配置就能连上。配置成别的地址（例如 staging）时原样使用。此前开发构建不看配置，
 * 一律连电脑的 8000 端口，电脑上没起后端时会话请求一直挂着，App 停在白屏（D-067）。
 */
export function resolveBaseUrl(configured: string, isDev: boolean, metroHostUri: string | undefined): string {
  const origin = normalizeOrigin(configured)
  const local = LOCAL_ORIGIN.exec(origin)
  const metroHost = metroHostUri?.split(':')[0]

  if (isDev && local && metroHost) {
    return `${local[1] ?? 'http'}://${metroHost}:${local[3] ?? '8000'}`
  }

  return origin
}

export const getBaseUrl = () => resolveBaseUrl(mobileEnv.apiBaseUrl, __DEV__, Constants.expoConfig?.hostUri)

/** Engine REST 前缀（Nest `globalPrefix` = api/v1） */
export const getApiBaseUrl = () => `${getBaseUrl()}/api/v1`
