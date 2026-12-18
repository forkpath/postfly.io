import * as z from 'zod'

import { DEVICE_CODE_GRANT_TYPE, deviceApprovalPath, EXTENSION_CLIENT_ID } from '@libs/auth-contract'

/** A sign-in the person has started and not yet approved on the web. */
export interface PendingSignIn {
  /** Secret half of the code pair; only the extension ever sees it. */
  readonly deviceCode: string
  /** The half the person compares with the web approval page. */
  readonly userCode: string
  /** The web page that approves this sign-in. */
  readonly approvalUrl: string
  /** How long to wait between two polls. */
  readonly intervalMs: number
  /** When the code stops working, as epoch milliseconds. */
  readonly expiresAt: number
}

/** Why the last sign-in ended without a session. */
export type SignInProblem = 'denied' | 'expired' | 'unreachable'

/** Where the sign-in keeps its state, so a restarted background worker can pick it up. */
export interface SignInStore {
  getPending(): Promise<PendingSignIn | null>
  setPending(pending: PendingSignIn | null): Promise<void>
  setToken(token: string | null): Promise<void>
  setProblem(problem: SignInProblem | null): Promise<void>
}

export interface SignInDeps {
  readonly fetch: typeof fetch
  /** Origin of the API, without a trailing slash. */
  readonly apiBaseUrl: string
  /** Origin of the web app, without a trailing slash. */
  readonly webUrl: string
  readonly store: SignInStore
  readonly now: () => number
  readonly wait: (ms: number) => Promise<void>
}

/** RFC 8628 §3.5: on `slow_down` every later poll waits five seconds longer. */
export const SLOW_DOWN_STEP_MS = 5_000

const codeSchema = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1),
  expires_in: z.number().positive(),
  interval: z.number().positive()
})
const tokenSchema = z.object({ access_token: z.string().min(1) })
const refusalSchema = z.object({ error: z.string() })

const trimSlash = (url: string) => url.replace(/\/+$/, '')

async function postJson(deps: SignInDeps, path: string, body: Record<string, string>): Promise<Response> {
  return deps.fetch(`${trimSlash(deps.apiBaseUrl)}/api/auth${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    body: JSON.stringify(body)
  })
}

/**
 * Asks the server for a code pair and remembers it. Starting again replaces an earlier pending
 * sign-in: its code is simply never polled again and runs out on the server.
 */
export async function startSignIn(deps: SignInDeps): Promise<PendingSignIn> {
  await deps.store.setProblem(null)
  let pending: PendingSignIn
  try {
    const response = await postJson(deps, '/device/code', { client_id: EXTENSION_CLIENT_ID })
    if (!response.ok) throw new Error(`Device code refused: ${response.status}`)
    const code = codeSchema.parse(await response.json())
    pending = {
      deviceCode: code.device_code,
      userCode: code.user_code,
      approvalUrl: trimSlash(deps.webUrl) + deviceApprovalPath(code.user_code),
      intervalMs: code.interval * 1000,
      expiresAt: deps.now() + code.expires_in * 1000
    }
  } catch (error) {
    await deps.store.setProblem('unreachable')
    throw error
  }
  await deps.store.setPending(pending)
  return pending
}

export type PollOutcome =
  | { readonly kind: 'token'; readonly token: string }
  | { readonly kind: 'pending' | 'slowDown' | 'denied' | 'expired' | 'unreachable' }

/** One token request for a pending sign-in. Never throws. */
export async function pollOnce(deps: SignInDeps, pending: PendingSignIn): Promise<PollOutcome> {
  try {
    const response = await postJson(deps, '/device/token', {
      grant_type: DEVICE_CODE_GRANT_TYPE,
      device_code: pending.deviceCode,
      client_id: EXTENSION_CLIENT_ID
    })
    const body: unknown = await response.json()
    if (response.ok) return { kind: 'token', token: tokenSchema.parse(body).access_token }
    switch (refusalSchema.parse(body).error) {
      case 'authorization_pending':
        return { kind: 'pending' }
      case 'slow_down':
        return { kind: 'slowDown' }
      case 'access_denied':
        return { kind: 'denied' }
      case 'expired_token':
      case 'invalid_grant':
        return { kind: 'expired' }
      default:
        return { kind: 'unreachable' }
    }
  } catch {
    return { kind: 'unreachable' }
  }
}

/**
 * Polls until the pending sign-in ends: a session token, a refusal, or the code running out.
 * A server that cannot be reached is tried again until the code expires. Returns at once when
 * nothing is pending, so calling it again after a restart is always safe.
 */
export async function finishSignIn(deps: SignInDeps): Promise<void> {
  for (;;) {
    const pending = await deps.store.getPending()
    if (!pending) return
    if (deps.now() >= pending.expiresAt) return end(deps, 'expired')

    const outcome = await pollOnce(deps, pending)
    // The person may have cancelled or started again while the request was out.
    const current = await deps.store.getPending()
    if (current?.deviceCode !== pending.deviceCode) continue

    switch (outcome.kind) {
      case 'token':
        await deps.store.setToken(outcome.token)
        return end(deps, null)
      case 'denied':
      case 'expired':
        return end(deps, outcome.kind)
      case 'slowDown':
        await deps.store.setPending({ ...pending, intervalMs: pending.intervalMs + SLOW_DOWN_STEP_MS })
        await deps.wait(pending.intervalMs + SLOW_DOWN_STEP_MS)
        break
      case 'pending':
      case 'unreachable':
        await deps.wait(pending.intervalMs)
        break
    }
  }
}

async function end(deps: SignInDeps, problem: SignInProblem | null): Promise<void> {
  await deps.store.setPending(null)
  await deps.store.setProblem(problem)
}

/** Drops a pending sign-in without an answer; its code runs out on the server. */
export async function cancelSignIn(store: SignInStore): Promise<void> {
  await store.setPending(null)
  await store.setProblem(null)
}
