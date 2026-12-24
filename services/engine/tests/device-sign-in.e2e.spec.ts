import type { NestExpressApplication } from '@nestjs/platform-express'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { DEVICE_CODE_GRANT_TYPE, EXTENSION_CLIENT_ID, isExtensionSession } from '@libs/auth-contract'
import { prisma } from '@libs/pg-dao'
import { createIdentity, createOrganization, responseCookie } from '@libs/testing-server'

import { createEngineApplication } from '~/application'

const codeSchema = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1),
  expires_in: z.number().int().positive(),
  interval: z.number().int().positive()
})
const tokenSchema = z.object({ access_token: z.string().min(1), token_type: z.literal('Bearer') })
const refusalSchema = z.object({ error: z.string() })
const sessionsSchema = z.array(z.object({ token: z.string(), userAgent: z.string().nullish() }))

const EXTENSION_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0.0.0'

describe('@m1.3 Extension sign-in by device code over production HTTP and PostgreSQL', () => {
  let app: NestExpressApplication
  let baseURL: string

  let owner: { id: string; cookie: string }
  let other: { id: string; cookie: string }
  let orgId: string

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(baseURL + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body)
    })
  const assets = (headers: Record<string, string>) =>
    fetch(`${baseURL}/api/v1/organizations/${encodeURIComponent(orgId)}/assets`, { headers })
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

  async function signIn() {
    const identity = await createIdentity('user')
    const response = await post('/api/auth/sign-in/email', { email: identity.email, password: identity.password })
    return { id: identity.id, cookie: responseCookie(response) }
  }
  async function requestCode(clientId = EXTENSION_CLIENT_ID) {
    return post('/api/auth/device/code', { client_id: clientId })
  }
  async function newCode() {
    const response = await requestCode()
    expect(response.status, await response.clone().text()).toBe(200)
    return codeSchema.parse(await response.json())
  }
  const poll = (deviceCode: string, clientId = EXTENSION_CLIENT_ID) =>
    post(
      '/api/auth/device/token',
      { grant_type: DEVICE_CODE_GRANT_TYPE, device_code: deviceCode, client_id: clientId },
      { 'user-agent': EXTENSION_AGENT }
    )
  const refusal = async (response: Response) => {
    expect(response.status).toBeGreaterThanOrEqual(400)
    return refusalSchema.parse(await response.json()).error
  }
  const review = (userCode: string, cookie: string) =>
    fetch(`${baseURL}/api/auth/device?user_code=${encodeURIComponent(userCode)}`, { headers: { cookie } })
  const decide = (decision: 'approve' | 'deny', userCode: string, cookie: string) =>
    post(`/api/auth/device/${decision}`, { userCode }, { cookie })
  /** Polling faster than the interval answers `slow_down`, so wait it out as the extension does. */
  const waitInterval = (seconds: number) => new Promise(resolve => setTimeout(resolve, seconds * 1000 + 200))

  beforeAll(async () => {
    app = await createEngineApplication()
    await app.listen(0, '127.0.0.1')
    baseURL = await app.getUrl()
    owner = await signIn()
    other = await signIn()
    orgId = (await createOrganization(owner.id)).id
  })

  afterAll(async () => {
    await app?.close()
    await prisma.$disconnect()
  })

  it('C-1.6 gives the extension its own session once the person approves on the web', async () => {
    const code = await newCode()
    expect(await refusal(await poll(code.device_code))).toBe('authorization_pending')

    const reviewed = await review(code.user_code, owner.cookie)
    expect(reviewed.status).toBe(200)
    expect(await reviewed.json()).toMatchObject({ status: 'pending', client_id: EXTENSION_CLIENT_ID })
    expect((await decide('approve', code.user_code, owner.cookie)).status).toBe(200)

    await waitInterval(code.interval)
    const granted = await poll(code.device_code)
    expect(granted.status, await granted.clone().text()).toBe(200)
    const { access_token: token } = tokenSchema.parse(await granted.json())

    expect((await assets(bearer(token))).status).toBe(200)
    expect((await assets({})).status).toBe(401)
    expect((await assets(bearer('not-a-session'))).status).toBe(401)

    const listed = await fetch(baseURL + '/api/auth/list-sessions', { headers: { cookie: owner.cookie } })
    const sessions = sessionsSchema.parse(await listed.json())
    const extension = sessions.filter(session => isExtensionSession(session.userAgent))
    expect(extension.map(session => session.token)).toEqual([token])
    expect(extension[0]?.userAgent).toContain('Chrome/140')
    expect(sessions.length).toBeGreaterThan(1)

    await waitInterval(code.interval)
    expect(await refusal(await poll(code.device_code))).toBe('invalid_grant')
  }, 30_000)

  it('C-1.6 revoking the extension session on the web signs the extension out and nothing else', async () => {
    const code = await newCode()
    await review(code.user_code, owner.cookie)
    await decide('approve', code.user_code, owner.cookie)
    await waitInterval(code.interval)
    const { access_token: token } = tokenSchema.parse(await (await poll(code.device_code)).json())
    expect((await assets(bearer(token))).status).toBe(200)

    const revoked = await post('/api/auth/revoke-session', { token }, { cookie: owner.cookie })
    expect(revoked.status, await revoked.clone().text()).toBe(200)

    expect((await assets(bearer(token))).status).toBe(401)
    expect((await assets({ cookie: owner.cookie })).status).toBe(200)
  }, 30_000)

  it('C-1.6 refuses a denied code, an unknown client and an approval by someone else', async () => {
    expect(await refusal(await requestCode('some-other-client'))).toBe('invalid_client')

    const denied = await newCode()
    await review(denied.user_code, owner.cookie)
    expect((await decide('deny', denied.user_code, owner.cookie)).status).toBe(200)
    await waitInterval(denied.interval)
    expect(await refusal(await poll(denied.device_code))).toBe('access_denied')

    const claimed = await newCode()
    await review(claimed.user_code, owner.cookie)
    expect((await decide('approve', claimed.user_code, other.cookie)).status).toBe(403)
    expect((await decide('approve', claimed.user_code, '')).status).toBe(401)
    await waitInterval(claimed.interval)
    expect(await refusal(await poll(claimed.device_code))).toBe('authorization_pending')
    await waitInterval(claimed.interval)
    expect(await refusal(await poll(claimed.device_code, 'some-other-client'))).toBe('invalid_client')
  }, 30_000)
})
