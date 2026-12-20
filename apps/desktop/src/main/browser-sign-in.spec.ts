import { createHash } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { desktopCallbackUrl, parseDesktopSignInRequest } from '@libs/auth-contract'

import { BROWSER_SIGN_IN_TTL_MS, callbackLinkFromArgv, canOpenInBrowser, createBrowserSignIn } from './browser-sign-in'

const ORIGIN = 'https://postfly.example'
const CODE = 'a1B2'.repeat(8)

function setup(answer: () => Promise<Response> = async () => Response.json({ token: 't', user: {} })) {
  let time = 1_000_000
  const opened: string[] = []
  const fetch = vi.fn(async (_input: string, _init: RequestInit) => answer())
  const signIn = createBrowserSignIn({
    origin: `${ORIGIN}/ignored/path`,
    fetch,
    openExternal: async url => {
      opened.push(url)
    },
    now: () => time
  })
  /** What the browser page was given for the latest attempt. */
  const attempt = () => {
    const url = new URL(opened[opened.length - 1] ?? '')
    const request = parseDesktopSignInRequest(Object.fromEntries(url.searchParams))
    if (!request) throw new Error('the opened page carries no usable attempt')
    return { url, ...request }
  }
  return { signIn, fetch, opened, attempt, advance: (ms: number) => (time += ms) }
}

describe('@m1.1 desktop sign-in through the system browser', () => {
  it('opens the web sign-in page with the public half of a fresh secret', async () => {
    const { signIn, attempt, opened } = setup()
    expect(await signIn.start('google')).toBe(true)

    const first = attempt()
    expect(first.url.origin + first.url.pathname).toBe(`${ORIGIN}/auth/desktop`)
    expect(first.provider).toBe('google')

    expect(await signIn.start('not-a-provider')).toBe(true)
    const second = attempt()
    expect(second.provider).toBeUndefined()
    expect(second.state).not.toBe(first.state)
    expect(second.codeChallenge).not.toBe(first.codeChallenge)
    expect(opened).toHaveLength(2)
  })

  it('exchanges the code that comes back with the secret only this app holds', async () => {
    const { signIn, attempt, fetch } = setup()
    await signIn.start('github')
    const { state, codeChallenge } = attempt()

    expect(await signIn.handleLink(desktopCallbackUrl(CODE, state))).toBe('signed-in')

    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0] ?? []
    expect(url).toBe(`${ORIGIN}/api/auth/electron/token`)
    expect(init?.method).toBe('POST')
    expect(init?.credentials).toBe('include')
    expect(init?.headers).toEqual({ 'content-type': 'application/json', origin: ORIGIN })
    const body = JSON.parse(String(init?.body)) as { token: string; state: string; code_verifier: string }
    expect(body.token).toBe(CODE)
    expect(body.state).toBe(state)
    // The verifier never appeared in the browser; only its hash did.
    expect(createHash('sha256').update(body.code_verifier).digest('base64url')).toBe(codeChallenge)
    expect(codeChallenge).not.toContain(body.code_verifier)
  })

  it('accepts a callback once', async () => {
    const { signIn, attempt, fetch } = setup()
    await signIn.start('google')
    const link = desktopCallbackUrl(CODE, attempt().state)

    expect(await signIn.handleLink(link)).toBe('signed-in')
    expect(await signIn.handleLink(link)).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('ignores links it did not ask for', async () => {
    const { signIn, attempt, fetch } = setup()
    const stranger = desktopCallbackUrl(CODE, 'x'.repeat(43))

    // Nothing started yet.
    expect(await signIn.handleLink(stranger)).toBeNull()

    await signIn.start('google')
    const first = attempt().state
    expect(await signIn.handleLink(stranger)).toBeNull()
    expect(await signIn.handleLink('postfly://expo-sharing')).toBeNull()
    expect(await signIn.handleLink('https://postfly.example/auth/callback#token=abc')).toBeNull()

    // Starting again retires the earlier attempt.
    await signIn.start('google')
    expect(await signIn.handleLink(desktopCallbackUrl(CODE, first))).toBeNull()
    expect(fetch).not.toHaveBeenCalled()

    // A stranger's link does not spend the attempt in progress.
    expect(await signIn.handleLink(desktopCallbackUrl(CODE, attempt().state))).toBe('signed-in')
  })

  it('fails without asking the server once the attempt is too old', async () => {
    const { signIn, attempt, fetch, advance } = setup()
    await signIn.start('google')
    const link = desktopCallbackUrl(CODE, attempt().state)
    advance(BROWSER_SIGN_IN_TTL_MS + 1)

    expect(await signIn.handleLink(link)).toBe('failed')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('fails when the server refuses the code or cannot be reached', async () => {
    const refused = setup(async () => Response.json({ message: 'Invalid or expired token.' }, { status: 404 }))
    await refused.signIn.start('google')
    expect(await refused.signIn.handleLink(desktopCallbackUrl(CODE, refused.attempt().state))).toBe('failed')

    const offline = setup(async () => {
      throw new Error('net::ERR_INTERNET_DISCONNECTED')
    })
    await offline.signIn.start('google')
    expect(await offline.signIn.handleLink(desktopCallbackUrl(CODE, offline.attempt().state))).toBe('failed')
  })

  it('reports a browser that cannot be opened and keeps no attempt', async () => {
    const fetch = vi.fn(async () => Response.json({}))
    let captured = ''
    const signIn = createBrowserSignIn({
      origin: ORIGIN,
      fetch,
      openExternal: async url => {
        captured = url
        throw new Error('no handler')
      }
    })
    expect(await signIn.start('google')).toBe(false)
    const state = new URL(captured).searchParams.get('state') ?? ''
    expect(await signIn.handleLink(desktopCallbackUrl(CODE, state))).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('only opens secure sites, or loopback while developing', async () => {
    expect(canOpenInBrowser('https://postfly.io')).toBe(true)
    expect(canOpenInBrowser('http://127.0.0.1:4010')).toBe(true)
    expect(canOpenInBrowser('http://localhost:3000')).toBe(true)
    expect(canOpenInBrowser('http://postfly.io')).toBe(false)
    expect(canOpenInBrowser('file:///etc/passwd')).toBe(false)
    expect(canOpenInBrowser('not a url')).toBe(false)

    const openExternal = vi.fn(async () => undefined)
    const signIn = createBrowserSignIn({ origin: 'http://postfly.io', fetch: vi.fn(), openExternal })
    expect(await signIn.start('google')).toBe(false)
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('finds the callback link among launch arguments', () => {
    const link = desktopCallbackUrl(CODE, 's'.repeat(43))
    expect(callbackLinkFromArgv(['Postfly.exe', '--allow-file-access', link])).toBe(link)
    expect(callbackLinkFromArgv(['Postfly.exe', 'postfly://expo-sharing', '--flag'])).toBeUndefined()
    expect(callbackLinkFromArgv([])).toBeUndefined()
  })
})
