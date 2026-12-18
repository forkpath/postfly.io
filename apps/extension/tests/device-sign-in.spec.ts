import type { PendingSignIn, SignInDeps, SignInProblem, SignInStore } from '~/lib/auth/device-sign-in'

import { describe, expect, it, vi } from 'vitest'

import { cancelSignIn, finishSignIn, pollOnce, SLOW_DOWN_STEP_MS, startSignIn } from '~/lib/auth/device-sign-in'

const API = 'https://api.example.test'
const WEB = 'https://app.example.test/'

interface Call {
  readonly url: string
  readonly body: Record<string, string>
  readonly credentials: RequestCredentials | undefined
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}
const refusal = (error: string) => json({ error }, 400)

function harness(answers: (Response | Error)[], initial: PendingSignIn | null = null) {
  const state = {
    pending: initial,
    token: null as string | null,
    problem: null as SignInProblem | null,
    clock: 1_000_000,
    waits: [] as number[],
    calls: [] as Call[]
  }
  const store: SignInStore = {
    getPending: async () => state.pending,
    setPending: async pending => void (state.pending = pending),
    setToken: async token => void (state.token = token),
    setProblem: async problem => void (state.problem = problem)
  }
  const deps: SignInDeps = {
    fetch: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      state.calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body)) as Record<string, string>,
        credentials: init?.credentials
      })
      const answer = answers.shift()
      if (!answer) throw new Error('No answer left for ' + String(input))
      if (answer instanceof Error) throw answer
      return answer
    }),
    apiBaseUrl: API,
    webUrl: WEB,
    store,
    now: () => state.clock,
    wait: async ms => {
      state.waits.push(ms)
      state.clock += ms
    }
  }
  return { state, deps, store }
}

const pending = (overrides: Partial<PendingSignIn> = {}): PendingSignIn => ({
  deviceCode: 'device-1',
  userCode: 'ABCD2345',
  approvalUrl: 'https://app.example.test/auth/device/ABCD2345',
  intervalMs: 2_000,
  expiresAt: 1_000_000 + 600_000,
  ...overrides
})

describe('@m1.3 C-1.6 extension sign-in by device code', () => {
  it('asks for a code as the extension client and remembers where to approve it', async () => {
    const { state, deps } = harness([
      json({ device_code: 'device-1', user_code: 'ABCD2345', expires_in: 600, interval: 2 })
    ])
    state.problem = 'expired'

    await expect(startSignIn(deps)).resolves.toEqual(pending())

    expect(state.pending).toEqual(pending())
    expect(state.problem).toBeNull()
    expect(state.calls).toEqual([
      { url: `${API}/api/auth/device/code`, body: { client_id: 'postfly-extension' }, credentials: 'omit' }
    ])
  })

  it.each([
    ['the server refuses', json({ error: 'invalid_client' }, 400)],
    ['the server cannot be reached', new TypeError('Failed to fetch')],
    ['the answer is not a code', json({ ok: true })]
  ])('reports the server as unreachable when %s, and leaves nothing pending', async (_, answer) => {
    const { state, deps } = harness([answer])

    await expect(startSignIn(deps)).rejects.toThrow()

    expect(state.pending).toBeNull()
    expect(state.problem).toBe('unreachable')
  })

  it.each([
    ['authorization_pending', 'pending'],
    ['slow_down', 'slowDown'],
    ['access_denied', 'denied'],
    ['expired_token', 'expired'],
    ['invalid_grant', 'expired'],
    ['server_error', 'unreachable']
  ])('reads the refusal %s as %s', async (error, kind) => {
    const { state, deps } = harness([refusal(error)])

    await expect(pollOnce(deps, pending())).resolves.toEqual({ kind })

    expect(state.calls[0]).toEqual({
      url: `${API}/api/auth/device/token`,
      body: {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: 'device-1',
        client_id: 'postfly-extension'
      },
      credentials: 'omit'
    })
  })

  it('reads a network failure and an unreadable answer as unreachable', async () => {
    await expect(pollOnce(harness([new TypeError('offline')]).deps, pending())).resolves.toEqual({
      kind: 'unreachable'
    })
    await expect(pollOnce(harness([json({ nothing: true })]).deps, pending())).resolves.toEqual({
      kind: 'unreachable'
    })
  })

  it('waits the interval between polls and keeps the token once the person approves', async () => {
    const { state, deps } = harness(
      [refusal('authorization_pending'), new TypeError('offline'), json({ access_token: 'session-token' })],
      pending()
    )

    await finishSignIn(deps)

    expect(state.token).toBe('session-token')
    expect(state.pending).toBeNull()
    expect(state.problem).toBeNull()
    expect(state.waits).toEqual([2_000, 2_000])
  })

  it('slows down for good when the server says so', async () => {
    const { state, deps } = harness(
      [refusal('slow_down'), refusal('authorization_pending'), json({ access_token: 'session-token' })],
      pending()
    )

    await finishSignIn(deps)

    expect(state.waits).toEqual([2_000 + SLOW_DOWN_STEP_MS, 2_000 + SLOW_DOWN_STEP_MS])
    expect(state.token).toBe('session-token')
  })

  it.each([
    ['access_denied', 'denied'],
    ['expired_token', 'expired']
  ] as const)('ends without a token on %s and says why', async (error, problem) => {
    const { state, deps } = harness([refusal(error)], pending())

    await finishSignIn(deps)

    expect(state.token).toBeNull()
    expect(state.pending).toBeNull()
    expect(state.problem).toBe(problem)
  })

  it('stops asking once the code has run out', async () => {
    const { state, deps } = harness(
      [refusal('authorization_pending'), refusal('authorization_pending')],
      pending({ expiresAt: 1_000_000 + 3_000 })
    )

    await finishSignIn(deps)

    expect(state.calls).toHaveLength(2)
    expect(state.pending).toBeNull()
    expect(state.problem).toBe('expired')
  })

  it('does nothing when no sign-in is pending', async () => {
    const { state, deps } = harness([])

    await finishSignIn(deps)

    expect(state.calls).toEqual([])
    expect(state.problem).toBeNull()
  })

  it('drops a token that arrives after the person cancelled', async () => {
    const { state, deps, store } = harness([], pending())
    const fetch = vi.fn(async () => {
      await cancelSignIn(store)
      return json({ access_token: 'late-token' })
    })

    await finishSignIn({ ...deps, fetch })

    expect(state.token).toBeNull()
    expect(state.pending).toBeNull()
    expect(state.problem).toBeNull()
  })

  it('follows a newer sign-in when the person started again mid-poll', async () => {
    const { state, deps, store } = harness([], pending())
    const answers = [
      async () => {
        await store.setPending(pending({ deviceCode: 'device-2', userCode: 'WXYZ6789' }))
        return json({ access_token: 'token-for-the-old-code' })
      },
      async () => json({ access_token: 'token-for-the-new-code' })
    ]
    const seen: string[] = []
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      seen.push((JSON.parse(String(init?.body)) as { device_code: string }).device_code)
      const next = answers.shift()
      if (!next) throw new Error('No answer left')
      return next()
    })

    await finishSignIn({ ...deps, fetch })

    expect(seen).toEqual(['device-1', 'device-2'])
    expect(state.token).toBe('token-for-the-new-code')
  })
})
