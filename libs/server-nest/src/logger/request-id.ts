import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

/** 网关（Kong correlation-id 插件）写入、各服务沿用并回给客户端的请求 id 头。 */
export const REQUEST_ID_HEADER = 'x-request-id'

/** 头由客户端可控：只接受短的、无空白和控制字符的标识，其它一律重新生成，避免污染日志。 */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/

export function requestIdFrom(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header
  return value && REQUEST_ID_PATTERN.test(value) ? value : randomUUID()
}

/**
 * pino-http 的 genReqId：沿用上游的请求 id，没有或不合法时生成一个，并写回响应头。
 * 同一个 id 随后出现在访问日志、领域事件的 correlationId 和 worker 日志里。
 */
export function assignRequestId(request: IncomingMessage, response: ServerResponse): string {
  const id = requestIdFrom(request.headers[REQUEST_ID_HEADER])
  response.setHeader(REQUEST_ID_HEADER, id)
  return id
}
