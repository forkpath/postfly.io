import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import {
  APP_ENTRY,
  createAppProtocolHandler,
  decideNavigation,
  forwardedRequestHeaders,
  forwardedResponseHeaders,
  resolveAppRequest
} from './app-protocol'

const root = path.resolve('/opt/postfly/renderer')
const options = { apiEndpoint: 'https://postfly.io', rendererRoot: root }

describe('resolveAppRequest', () => {
  it('forwards /api requests to the configured server and nowhere else', () => {
    expect(resolveAppRequest('app://postfly/api/v1/organizations/o1/assets?limit=8', options)).toEqual({
      kind: 'api',
      url: 'https://postfly.io/api/v1/organizations/o1/assets?limit=8'
    })
    // A path on the configured endpoint never leaks into the target.
    expect(
      resolveAppRequest('app://postfly/api/auth/get-session', { ...options, apiEndpoint: 'https://a.io/x' })
    ).toEqual({ kind: 'api', url: 'https://a.io/api/auth/get-session' })
  })

  it('serves interface files from the renderer directory', () => {
    expect(resolveAppRequest('app://postfly/', options)).toEqual({ kind: 'file', path: path.join(root, 'index.html') })
    expect(resolveAppRequest('app://postfly/index.html', options)).toEqual({
      kind: 'file',
      path: path.join(root, 'index.html')
    })
    expect(resolveAppRequest('app://postfly/assets/a%20b.js', options)).toEqual({
      kind: 'file',
      path: path.join(root, 'assets', 'a b.js')
    })
    // "/apiary.js" is a file, not an API call.
    expect(resolveAppRequest('app://postfly/apiary.js', options).kind).toBe('file')
  })

  it('rejects other hosts, other schemes and paths that leave the renderer directory', () => {
    expect(resolveAppRequest('app://elsewhere/index.html', options)).toEqual({ kind: 'reject', status: 404 })
    expect(resolveAppRequest('https://postfly/index.html', options)).toEqual({ kind: 'reject', status: 404 })
    expect(resolveAppRequest('not a url', options)).toEqual({ kind: 'reject', status: 400 })
    expect(resolveAppRequest('app://postfly/%2e%2e%2f%2e%2e%2fetc%2fpasswd', options)).toEqual({
      kind: 'reject',
      status: 403
    })
    expect(resolveAppRequest('app://postfly/..%5c..%5csecret', options).kind).not.toBe('api')
    expect(resolveAppRequest('app://postfly/a%00b', options)).toEqual({ kind: 'reject', status: 400 })
    expect(resolveAppRequest('app://postfly/%E0%A4%A', options)).toEqual({ kind: 'reject', status: 400 })
  })
})

describe('forwarded headers', () => {
  it('sends the request as the server origin and leaves cookies to the main process', () => {
    const headers = forwardedRequestHeaders(
      new Headers({
        origin: 'app://postfly',
        referer: 'app://postfly/index.html',
        cookie: 'forged=1',
        host: 'postfly',
        'content-type': 'application/json',
        'x-client-platform': 'web-client'
      }),
      'https://postfly.io'
    )
    expect(Object.fromEntries(headers)).toEqual({
      origin: 'https://postfly.io',
      'content-type': 'application/json',
      'x-client-platform': 'web-client'
    })
  })

  it('keeps session cookies and transport details away from the page', () => {
    const headers = forwardedResponseHeaders(
      new Headers({
        'set-cookie': 'postfly.session_token=secret; HttpOnly',
        'content-encoding': 'gzip',
        'content-length': '12',
        'content-type': 'application/json',
        'x-request-id': 'r1'
      })
    )
    expect(Object.fromEntries(headers)).toEqual({ 'content-type': 'application/json', 'x-request-id': 'r1' })
  })
})

describe('createAppProtocolHandler', () => {
  it('forwards an API call with its method and body, including the stored session', async () => {
    const fetch = vi.fn(async () => new Response('{"ok":true}', { status: 201, headers: { 'set-cookie': 'a=b' } }))
    const handler = createAppProtocolHandler({ ...options, fetch })

    const response = await handler(
      new Request('app://postfly/api/auth/sign-in/email', {
        method: 'POST',
        body: '{"email":"a@b.c"}',
        headers: { 'content-type': 'application/json', origin: 'app://postfly' }
      })
    )

    expect(response.status).toBe(201)
    expect(await response.text()).toBe('{"ok":true}')
    expect(response.headers.get('set-cookie')).toBeNull()
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit & { duplex?: string }]
    expect(url).toBe('https://postfly.io/api/auth/sign-in/email')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.redirect).toBe('manual')
    expect(init.duplex).toBe('half')
    expect(new Headers(init.headers).get('origin')).toBe('https://postfly.io')
    expect(await new Response(init.body).text()).toBe('{"email":"a@b.c"}')
  })

  it('sends no body for GET and passes through responses that cannot have one', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }))
    const handler = createAppProtocolHandler({ ...options, fetch })

    const response = await handler(new Request('app://postfly/api/v1/flags'))

    expect(response.status).toBe(204)
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit & { duplex?: string }]
    expect(init.body).toBeUndefined()
    expect(init.duplex).toBeUndefined()
  })

  it('reports an unreachable server as a network error', async () => {
    const handler = createAppProtocolHandler({ ...options, fetch: vi.fn().mockRejectedValue(new Error('offline')) })

    const response = await handler(new Request('app://postfly/api/auth/get-session'))

    expect(response.type).toBe('error')
  })

  it('reads interface files and answers 404 for missing ones', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('<html>'))
      .mockRejectedValueOnce(new Error('ERR_FILE_NOT_FOUND'))
    const handler = createAppProtocolHandler({ ...options, fetch })

    expect(await (await handler(new Request(APP_ENTRY))).text()).toBe('<html>')
    expect(fetch).toHaveBeenCalledWith(pathToFileURL(path.join(root, 'index.html')).href)
    expect((await handler(new Request('app://postfly/assets/missing.js'))).status).toBe(404)
  })

  it('never reads files for writes or serves other hosts', async () => {
    const fetch = vi.fn()
    const handler = createAppProtocolHandler({ ...options, fetch })

    expect((await handler(new Request('app://postfly/index.html', { method: 'POST', body: 'x' }))).status).toBe(405)
    expect((await handler(new Request('app://other/index.html'))).status).toBe(404)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('decideNavigation', () => {
  it('allows the entry document and its hash routes', () => {
    expect(decideNavigation(APP_ENTRY, APP_ENTRY)).toEqual({ kind: 'allow' })
    expect(decideNavigation(`${APP_ENTRY}#/library`, APP_ENTRY)).toEqual({ kind: 'allow' })
  })

  it('turns a same-origin path into a hash route of the entry document', () => {
    expect(decideNavigation('app://postfly/home', APP_ENTRY)).toEqual({
      kind: 'redirect',
      url: 'app://postfly/index.html#/home'
    })
    expect(decideNavigation('app://postfly/auth/login?redirectTo=%2Flibrary', APP_ENTRY)).toEqual({
      kind: 'redirect',
      url: 'app://postfly/index.html#/auth/login?redirectTo=%2Flibrary'
    })
    expect(decideNavigation('http://localhost:4200/home', 'http://localhost:4200/')).toEqual({
      kind: 'redirect',
      url: 'http://localhost:4200/#/home'
    })
  })

  it('keeps other sites, other schemes and API responses out of the window', () => {
    expect(decideNavigation('https://accounts.google.com/o/oauth2', APP_ENTRY)).toEqual({ kind: 'deny' })
    expect(decideNavigation('app://other/index.html', APP_ENTRY)).toEqual({ kind: 'deny' })
    expect(decideNavigation('file:///etc/passwd', APP_ENTRY)).toEqual({ kind: 'deny' })
    expect(decideNavigation('app://postfly/api/auth/callback/google', APP_ENTRY)).toEqual({ kind: 'deny' })
    expect(decideNavigation('::', APP_ENTRY)).toEqual({ kind: 'deny' })
  })
})
