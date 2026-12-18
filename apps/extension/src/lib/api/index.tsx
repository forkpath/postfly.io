import { createClient } from '@libs/api-client'
import { Platform } from '@libs/common'

import { appConfig } from '~/config/app'
import { clearAuthToken, getAuthToken } from '~/lib/auth/token'

// engine 的业务接口有全局前缀 /api/v1（见 services/engine/src/main.ts 的 setGlobalPrefix）。
// better-auth 走 authClient 不经过该前缀；其他业务 API 都要带 /api/v1。
export const apiClient = createClient({
  baseURL: `${appConfig.apiBaseUrl}/api/v1`,
  // 只认自己的令牌：不把浏览器里 Web 的 cookie 带给接口，否则服务端会把请求算到 Web 的会话上。
  withCredentials: false,
  headers: {
    'x-client-platform': Platform.EXTENSION
  }
})

// 插件用自己的会话令牌，不带 Web 的 cookie：popup、background（右键菜单、消息处理等）
// 任意上下文发出的请求都在这里带上令牌。未登录时不带，服务端按未登录处理。
apiClient.interceptors.request.use(async config => {
  const token = await getAuthToken()
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`)
  }
  return config
})

// 服务端不再认这个令牌（在 Web 的安全设置里被撤销，或已过期）：忘掉它，插件回到未登录。
apiClient.interceptors.response.use(undefined, async (error: unknown) => {
  if (isUnauthorized(error)) await clearAuthToken()
  throw error
})

function isUnauthorized(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('response' in error)) return false
  const { response } = error
  return typeof response === 'object' && response !== null && 'status' in response && response.status === 401
}
