import type { AxiosResponse } from 'axios'

export class ApiError extends Error {
  readonly code?: number
  readonly status?: number
  readonly data?: unknown
  readonly response?: AxiosResponse
  /** 服务端为这次请求分配的 id（X-Request-Id），报障和查日志时用。 */
  readonly requestId?: string

  constructor(message: string, opts?: { code?: number; status?: number; data?: unknown; response?: AxiosResponse }) {
    super(message)
    this.name = 'ApiError'
    this.code = opts?.code
    this.status = opts?.status
    this.data = opts?.data
    this.response = opts?.response
    const requestId: unknown = opts?.response?.headers?.['x-request-id']
    this.requestId = typeof requestId === 'string' && requestId ? requestId : undefined
  }
}

export class ApiNetworkError extends Error {
  readonly cause?: unknown

  constructor(message: string, cause?: unknown) {
    super(message)
    this.name = 'ApiNetworkError'
    this.cause = cause
  }
}
