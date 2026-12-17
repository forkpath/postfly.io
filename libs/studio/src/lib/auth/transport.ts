/**
 * Better Auth 的客户端只接受 http(s) 的 baseURL。桌面端打包后界面在 `app://postfly` 下，
 * 接口与界面同源（主进程转发 /api），但这个 origin 不是 http(s)。
 * 这时给客户端一个占位的 baseURL，发请求前再换回界面自己的 origin。
 */
export const EMBEDDED_AUTH_BASE_URL = 'http://embedded-app.invalid'

export interface AuthTransport {
  readonly baseURL: string | undefined
  readonly customFetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
}

export function resolveAuthTransport(
  pageOrigin: string | undefined,
  configuredBaseURL: string | undefined,
  send: (input: string, init?: RequestInit) => Promise<Response> = (input, init) => fetch(input, init)
): AuthTransport {
  // 显式配置了服务端地址（开发、预览环境直连后端）时照旧。
  if (configuredBaseURL) return { baseURL: configuredBaseURL }
  // 浏览器里的 http(s) 页面：Better Auth 自己取当前 origin。
  if (!pageOrigin || /^https?:\/\//.test(pageOrigin)) return { baseURL: undefined }
  return {
    baseURL: EMBEDDED_AUTH_BASE_URL,
    customFetchImpl: (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.startsWith(`${EMBEDDED_AUTH_BASE_URL}/`)) return Promise.reject(new Error('Unexpected auth request URL'))
      return send(pageOrigin + url.slice(EMBEDDED_AUTH_BASE_URL.length), init)
    }
  }
}
