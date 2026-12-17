import path from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * 打包后的界面从 `app://postfly/` 加载，而不是 `file://`：
 * - 界面有固定的 origin，本地存储不随安装路径变化；
 * - `/api/*` 由主进程转发到服务端，界面与接口同源。会话 cookie 留在主进程的
 *   cookie 存储里，界面里的脚本读不到，也不需要服务端为桌面端单独放开 CORS。
 */
export const APP_SCHEME = 'app'
export const APP_HOST = 'postfly'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`
export const APP_ENTRY = `${APP_ORIGIN}/index.html`

export type AppRoute =
  | { readonly kind: 'api'; readonly url: string }
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'reject'; readonly status: number }

export interface AppProtocolOptions {
  /** 服务端地址（协议 + 主机 + 端口），例如 https://postfly.io。 */
  readonly apiEndpoint: string
  /** 打包后的界面文件所在目录。 */
  readonly rendererRoot: string
}

/** 把一次 `app://` 请求归为：转发给服务端、读取界面文件，或拒绝。 */
export function resolveAppRequest(requestUrl: string, options: AppProtocolOptions): AppRoute {
  let url: URL
  try {
    url = new URL(requestUrl)
  } catch {
    return { kind: 'reject', status: 400 }
  }
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) return { kind: 'reject', status: 404 }

  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    // 只取 origin：服务端地址里即使带了路径，也不会被界面拼出别的目标。
    return { kind: 'api', url: `${new URL(options.apiEndpoint).origin}${url.pathname}${url.search}` }
  }

  let relative: string
  try {
    relative = decodeURIComponent(url.pathname)
  } catch {
    return { kind: 'reject', status: 400 }
  }
  if (relative.includes('\0')) return { kind: 'reject', status: 400 }
  const root = path.resolve(options.rendererRoot)
  const target = path.resolve(root, `.${relative === '/' ? '/index.html' : relative}`)
  // 解析后的路径必须仍在界面目录内，`..` 之类的写法到不了别处。
  if (target !== root && !target.startsWith(root + path.sep)) return { kind: 'reject', status: 403 }
  if (target === root) return { kind: 'file', path: path.join(root, 'index.html') }
  return { kind: 'file', path: target }
}

// 这些请求头由网络层自己生成，或描述的是界面这一侧的连接。
const DROPPED_REQUEST_HEADERS = ['host', 'origin', 'referer', 'cookie', 'connection', 'content-length']
// 转发时响应体已经解压；cookie 只进主进程的存储，不交给界面。
const DROPPED_RESPONSE_HEADERS = ['set-cookie', 'content-encoding', 'content-length', 'transfer-encoding', 'connection']

/** 转发给服务端的请求头：以服务端自己的 origin 发出，等同于一次同源请求。 */
export function forwardedRequestHeaders(headers: Headers, apiOrigin: string): Headers {
  const result = new Headers(headers)
  for (const name of DROPPED_REQUEST_HEADERS) result.delete(name)
  result.set('origin', apiOrigin)
  return result
}

/** 交还给界面的响应头。 */
export function forwardedResponseHeaders(headers: Headers): Headers {
  const result = new Headers(headers)
  for (const name of DROPPED_RESPONSE_HEADERS) result.delete(name)
  return result
}

type Fetch = (input: string, init?: RequestInit & { duplex?: 'half' }) => Promise<Response>

export interface AppProtocolDeps extends AppProtocolOptions {
  /** Electron 的 `net.fetch`：带上主进程 cookie 存储里的会话。 */
  readonly fetch: Fetch
}

const BODYLESS_STATUS = new Set([101, 204, 205, 304])

/** `protocol.handle('app', …)` 的处理函数。 */
export function createAppProtocolHandler(deps: AppProtocolDeps): (request: Request) => Promise<Response> {
  const apiOrigin = new URL(deps.apiEndpoint).origin
  return async request => {
    const route = resolveAppRequest(request.url, deps)
    if (route.kind === 'reject') return new Response(null, { status: route.status })
    if (route.kind === 'file') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })
      try {
        return await deps.fetch(pathToFileURL(route.path).href)
      } catch {
        return new Response(null, { status: 404 })
      }
    }
    const hasBody = request.method !== 'GET' && request.method !== 'HEAD' && request.body !== null
    try {
      const response = await deps.fetch(route.url, {
        method: request.method,
        headers: forwardedRequestHeaders(request.headers, apiOrigin),
        body: hasBody ? request.body : undefined,
        ...(hasBody ? { duplex: 'half' as const } : {}),
        // 跳转交给界面自己处理，主进程不替它跟到别的站点。
        credentials: 'include',
        redirect: 'manual',
        signal: request.signal
      })
      return new Response(BODYLESS_STATUS.has(response.status) ? null : response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: forwardedResponseHeaders(response.headers)
      })
    } catch {
      // 服务端连不上：界面按网络错误处理（与浏览器里断网一致）。
      return Response.error()
    }
  }
}

export type NavigationDecision =
  | { readonly kind: 'allow' }
  | { readonly kind: 'deny' }
  | { readonly kind: 'redirect'; readonly url: string }

/**
 * 窗口只停留在界面入口这一份文档上，页面切换走 hash。
 * 与 Web 共用的代码会写 `location.href = '/home'` 这种路径跳转：同源的路径改写成
 * 入口文档的 hash 路由；其他站点一律不在窗口内打开。
 */
export function decideNavigation(targetUrl: string, entryUrl: string): NavigationDecision {
  let target: URL
  let entry: URL
  try {
    target = new URL(targetUrl)
    entry = new URL(entryUrl)
  } catch {
    return { kind: 'deny' }
  }
  if (target.protocol !== entry.protocol || target.host !== entry.host) return { kind: 'deny' }
  if (target.pathname === entry.pathname && target.search === entry.search) return { kind: 'allow' }
  if (target.pathname === '/api' || target.pathname.startsWith('/api/')) return { kind: 'deny' }
  // Node 对自定义协议的 `origin` 返回 "null"，所以用协议和主机拼。
  const base = `${entry.protocol}//${entry.host}${entry.pathname}${entry.search}`
  return { kind: 'redirect', url: `${base}#${target.pathname}${target.search}` }
}
