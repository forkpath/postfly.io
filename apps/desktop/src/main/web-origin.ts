import type { Session } from 'electron'

/**
 * 上传与下载直接走对象存储的预签名地址，存储只对 Web 站点的 origin 放行 CORS。
 * 桌面端界面的 origin 是 `app://postfly`，所以这类跨源请求由主进程以 Web 站点的 origin 发出，
 * 再把响应里放行的 origin 换回界面的 origin。存储端不需要为桌面端另配规则，
 * 存储没有放行 Web 站点时，桌面端同样会被拦下。
 */
type HeaderValue = string | string[]

function findHeader(headers: Record<string, HeaderValue>, name: string): string | undefined {
  return Object.keys(headers).find(key => key.toLowerCase() === name)
}

/** 请求由界面发出（Origin 是界面的 origin）时，返回改用 Web origin 的请求头；否则返回 null。 */
export function bridgedRequestHeaders(
  headers: Record<string, string>,
  appOrigin: string,
  webOrigin: string
): Record<string, string> | null {
  const key = findHeader(headers, 'origin')
  if (!key || headers[key] !== appOrigin) return null
  return { ...headers, [key]: webOrigin }
}

/** 响应放行的是 Web origin 时，换成界面的 origin；通配或其他 origin 原样返回。 */
export function bridgedResponseHeaders(
  headers: Record<string, string[]>,
  appOrigin: string,
  webOrigin: string
): Record<string, string[]> {
  const key = findHeader(headers, 'access-control-allow-origin')
  if (!key || !headers[key]?.includes(webOrigin)) return headers
  return { ...headers, [key]: [appOrigin] }
}

export function installWebOriginBridge(session: Session, appOrigin: string, webOrigin: string): void {
  const filter = { urls: ['http://*/*', 'https://*/*'] }
  const bridged = new Set<number>()
  session.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
    const headers = bridgedRequestHeaders(details.requestHeaders, appOrigin, webOrigin)
    if (!headers) return callback({})
    bridged.add(details.id)
    callback({ requestHeaders: headers })
  })
  session.webRequest.onHeadersReceived(filter, (details, callback) => {
    if (!bridged.has(details.id) || !details.responseHeaders) return callback({})
    callback({ responseHeaders: bridgedResponseHeaders(details.responseHeaders, appOrigin, webOrigin) })
  })
  session.webRequest.onCompleted(filter, details => bridged.delete(details.id))
  session.webRequest.onErrorOccurred(filter, details => bridged.delete(details.id))
}
