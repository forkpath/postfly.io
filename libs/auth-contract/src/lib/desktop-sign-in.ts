import { SocialProvider } from '@libs/common'

/** The client id the desktop app names when a browser hands it a sign-in. */
export const DESKTOP_CLIENT_ID = 'postfly-desktop'

/** The web page a browser opens to sign the desktop app in. */
export const DESKTOP_SIGN_IN_PATH = '/auth/desktop'

/** The link the browser follows to hand a one-time code back to the desktop app. */
export const DESKTOP_CALLBACK_SCHEME = 'postfly'
const DESKTOP_CALLBACK_HOST = 'auth'
const DESKTOP_CALLBACK_PATH = '/callback'
const DESKTOP_CALLBACK_HASH = '#token='

/** What the desktop app sends along when it opens the browser. Neither value is a secret. */
export interface DesktopSignInRequest {
  /** Names this attempt; the desktop app only accepts a code that comes back with it. */
  readonly state: string
  /** SHA-256 of a secret that stays in the desktop app (PKCE, S256). */
  readonly codeChallenge: string
  /** The provider the person picked in the desktop app, if any. */
  readonly provider?: SocialProvider
}

const DESKTOP_REQUEST_VALUE = /^[A-Za-z0-9_-]{32,128}$/
const DESKTOP_CODE = /^[A-Za-z0-9]{16,128}$/

/** The address of the web page for one desktop sign-in attempt. */
export function desktopSignInPath(request: DesktopSignInRequest): string {
  const search = new URLSearchParams({ state: request.state, code_challenge: request.codeChallenge })
  if (request.provider) search.set('provider', request.provider)
  return `${DESKTOP_SIGN_IN_PATH}?${search.toString()}`
}

/** Reads a desktop sign-in attempt from the page's query; null when a value is missing or malformed. */
export function parseDesktopSignInRequest(search: {
  readonly state?: unknown
  readonly code_challenge?: unknown
  readonly provider?: unknown
}): DesktopSignInRequest | null {
  const { state, code_challenge: codeChallenge, provider } = search
  if (typeof state !== 'string' || !DESKTOP_REQUEST_VALUE.test(state)) return null
  if (typeof codeChallenge !== 'string' || !DESKTOP_REQUEST_VALUE.test(codeChallenge)) return null
  const known = Object.values(SocialProvider).find(value => value === provider)
  return { state, codeChallenge, ...(known ? { provider: known } : {}) }
}

const toBase64Url = (text: string) => btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromBase64Url = (text: string) => atob(text.replace(/-/g, '+').replace(/_/g, '/'))

/** The link that hands a one-time code to the desktop app, e.g. `postfly://auth/callback#token=…`. */
export function desktopCallbackUrl(code: string, state: string): string {
  const token = toBase64Url(JSON.stringify({ identifier: code, state }))
  return `${DESKTOP_CALLBACK_SCHEME}://${DESKTOP_CALLBACK_HOST}${DESKTOP_CALLBACK_PATH}${DESKTOP_CALLBACK_HASH}${token}`
}

/** Reads the code and state out of a callback link; null for any other link. */
export function parseDesktopCallbackUrl(link: string): { readonly code: string; readonly state: string } | null {
  const prefix = `${DESKTOP_CALLBACK_SCHEME}://${DESKTOP_CALLBACK_HOST}${DESKTOP_CALLBACK_PATH}`
  // Some systems hand the link over with a slash added after the path.
  const rest = link.startsWith(`${prefix}/#`) ? link.slice(prefix.length + 1) : link.slice(prefix.length)
  if (!link.startsWith(prefix) || !rest.startsWith(DESKTOP_CALLBACK_HASH)) return null
  try {
    const value: unknown = JSON.parse(fromBase64Url(decodeURIComponent(rest.slice(DESKTOP_CALLBACK_HASH.length))))
    if (!value || typeof value !== 'object') return null
    const { identifier, state } = value as { identifier?: unknown; state?: unknown }
    if (typeof identifier !== 'string' || !DESKTOP_CODE.test(identifier)) return null
    if (typeof state !== 'string' || !DESKTOP_REQUEST_VALUE.test(state)) return null
    return { code: identifier, state }
  } catch {
    return null
  }
}
