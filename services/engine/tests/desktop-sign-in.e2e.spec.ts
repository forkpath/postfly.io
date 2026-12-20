import { createHash, randomBytes } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { DESKTOP_CLIENT_ID } from '@libs/auth-contract'
import { prisma } from '@libs/pg-dao'
import { createIdentity, createOrganization, responseCookie } from '@libs/testing-server'

import { createEngineApplication } from '~/application'

const transferSchema = z.object({ electron_authorization_code: z.string().regex(/^[A-Za-z0-9]{32}$/) })
const tokenSchema = z.object({ token: z.string().min(1), user: z.object({ id: z.string() }) })
const sessionsSchema = z.array(z.object({ token: z.string() }))

/** What the desktop app keeps to itself (verifier) and what it shows the browser (state, challenge). */
function attempt() {
  const verifier = randomBytes(32).toString('base64url')
  return {
    verifier,
    state: randomBytes(32).toString('base64url'),
    challenge: createHash('sha256').update(verifier).digest('base64url')
  }
}

describe('@m1.1 Desktop sign-in through the browser over production HTTP and PostgreSQL', () => {
  let app: NestExpressApplication
  let baseURL: string

  let owner: { id: string; cookie: string }
  let orgId: string

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(baseURL + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', origin: baseURL, ...headers },
      body: JSON.stringify(body)
    })
  const assets = (headers: Record<string, string>) =>
    fetch(`${baseURL}/api/v1/organizations/${encodeURIComponent(orgId)}/assets`, { headers })

  /** The web page, signed in as `cookie`, asks for a code for one desktop attempt. */
  const transfer = (query: { state: string; challenge: string; clientId?: string }, cookie: string) =>
    post(
      `/api/auth/electron/transfer-user?${new URLSearchParams({
        client_id: query.clientId ?? DESKTOP_CLIENT_ID,
        state: query.state,
        code_challenge: query.challenge
      }).toString()}`,
      {},
      cookie ? { cookie } : {}
    )
  /** The desktop app exchanges the code; it sends no cookie of its own. */
  const exchange = (code: string, state: string, verifier: string) =>
    post('/api/auth/electron/token', { token: code, state, code_verifier: verifier })

  async function codeFor(query: { state: string; challenge: string }) {
    const response = await transfer(query, owner.cookie)
    expect(response.status, await response.clone().text()).toBe(200)
    return transferSchema.parse(await response.json()).electron_authorization_code
  }

  beforeAll(async () => {
    app = await createEngineApplication()
    await app.listen(0, '127.0.0.1')
    baseURL = await app.getUrl()
    const identity = await createIdentity('user')
    const signedIn = await post('/api/auth/sign-in/email', { email: identity.email, password: identity.password })
    owner = { id: identity.id, cookie: responseCookie(signedIn) }
    orgId = (await createOrganization(owner.id)).id
  })

  afterAll(async () => {
    await app?.close()
    await prisma.$disconnect()
  })

  it('gives the desktop app a session of its own for the person signed in on the web', async () => {
    const { verifier, state, challenge } = attempt()
    const code = await codeFor({ state, challenge })

    const exchanged = await exchange(code, state, verifier)
    expect(exchanged.status, await exchanged.clone().text()).toBe(200)
    const { token, user } = tokenSchema.parse(await exchanged.json())
    expect(user.id).toBe(owner.id)

    const desktopCookie = responseCookie(exchanged)
    expect(desktopCookie).toContain('postfly.session_token=')
    expect((await assets({ cookie: desktopCookie })).status).toBe(200)
    expect((await assets({})).status).toBe(401)

    const listed = await fetch(baseURL + '/api/auth/list-sessions', { headers: { cookie: owner.cookie } })
    const sessions = sessionsSchema.parse(await listed.json())
    expect(sessions.map(session => session.token)).toContain(token)
    expect(sessions.length).toBeGreaterThan(1)

    // Signing the desktop app out leaves the browser signed in.
    expect((await post('/api/auth/sign-out', {}, { cookie: desktopCookie })).status).toBe(200)
    expect((await assets({ cookie: owner.cookie })).status).toBe(200)
  })

  it('uses a code once', async () => {
    const { verifier, state, challenge } = attempt()
    const code = await codeFor({ state, challenge })
    expect((await exchange(code, state, verifier)).status).toBe(200)
    expect((await exchange(code, state, verifier)).status).toBe(404)
  })

  it('refuses a code without the secret of the app that started the attempt', async () => {
    const mine = attempt()
    const theirs = attempt()

    const wrongVerifier = await codeFor({ state: mine.state, challenge: mine.challenge })
    expect((await exchange(wrongVerifier, mine.state, theirs.verifier)).status).toBe(400)
    // A refused exchange spends the code: the right secret no longer works either.
    expect((await exchange(wrongVerifier, mine.state, mine.verifier)).status).toBe(404)

    const wrongState = await codeFor({ state: mine.state, challenge: mine.challenge })
    expect((await exchange(wrongState, theirs.state, mine.verifier)).status).toBe(400)

    expect((await exchange('A'.repeat(32), mine.state, mine.verifier)).status).toBe(404)
  })

  it('makes no code without a web session, for another client, or without a challenge', async () => {
    const { state, challenge } = attempt()
    expect((await transfer({ state, challenge }, '')).status).toBe(401)
    expect((await transfer({ state, challenge, clientId: 'some-other-client' }, owner.cookie)).status).toBe(400)
    expect((await transfer({ state, challenge: '' }, owner.cookie)).status).toBe(400)
    expect((await transfer({ state: '', challenge }, owner.cookie)).status).toBe(400)
  })
})
