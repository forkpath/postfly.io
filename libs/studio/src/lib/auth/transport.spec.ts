import { describe, expect, it, vi } from 'vitest'

import { EMBEDDED_AUTH_BASE_URL, resolveAuthTransport } from './transport'

describe('resolveAuthTransport', () => {
  it('keeps an explicitly configured API address', () => {
    expect(resolveAuthTransport('app://postfly', 'http://localhost:8000')).toEqual({ baseURL: 'http://localhost:8000' })
  })

  it('lets the auth client use the page origin on http(s) pages and outside a browser', () => {
    expect(resolveAuthTransport('https://postfly.io', undefined)).toEqual({ baseURL: undefined })
    expect(resolveAuthTransport('http://localhost:4200', '')).toEqual({ baseURL: undefined })
    expect(resolveAuthTransport(undefined, undefined)).toEqual({ baseURL: undefined })
  })

  it('sends auth requests to the page origin when the page is not served over http(s)', async () => {
    const send = vi.fn(async () => new Response('null'))
    const transport = resolveAuthTransport('app://postfly', '', send)
    expect(transport.baseURL).toBe(EMBEDDED_AUTH_BASE_URL)

    const init = { method: 'POST', body: '{}' }
    await transport.customFetchImpl?.(`${EMBEDDED_AUTH_BASE_URL}/api/auth/sign-in/email?x=1`, init)
    await transport.customFetchImpl?.(new URL(`${EMBEDDED_AUTH_BASE_URL}/api/auth/get-session`))

    expect(send.mock.calls).toEqual([
      ['app://postfly/api/auth/sign-in/email?x=1', init],
      ['app://postfly/api/auth/get-session', undefined]
    ])
  })

  it('refuses to send an auth request anywhere else', async () => {
    const send = vi.fn(async () => new Response('null'))
    const transport = resolveAuthTransport('app://postfly', undefined, send)

    await expect(transport.customFetchImpl?.('https://elsewhere.example/api/auth/get-session')).rejects.toThrow()
    await expect(transport.customFetchImpl?.(`${EMBEDDED_AUTH_BASE_URL}.evil.example/api`)).rejects.toThrow()
    expect(send).not.toHaveBeenCalled()
  })
})
