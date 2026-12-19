import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import type { ChildProcess } from 'node:child_process'

import { createClient } from './auth-client-native'
import { sessionCookieAuth } from './session-cookie'

// The simulator flows (apps/mobile/.maestro) run against scripts/testing/mobile-stub-api.mjs, and
// each try on a simulator costs a CI run. This spec drives that stand-in with what the app really
// uses to sign in: the Better Auth Expo plugin (only the native modules it imports are replaced, see
// vitest.config.mts) and the session cookie it stores, sent on REST requests. The content
// responses are checked against the contracts in libs/api-client (mobile-e2e-stub.spec.ts there).
/** Same shape as expo-secure-store. */
function memoryStore() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    getItemAsync: async (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    setItemAsync: async (key: string, value: string) => void values.set(key, value),
    deleteItemAsync: async (key: string) => void values.delete(key)
  }
}

function clients(base: string) {
  const storage = memoryStore()
  const authClient = createClient({
    baseURL: base,
    fetchOptions: { throw: true },
    mobile: { storage, cookiePrefix: 'postfly' },
    lastLoginMethod: { storage }
  })
  return { authClient, auth: sessionCookieAuth(() => authClient.getCookie()) }
}

const ORGANIZATION = 'org_mobile_e2e'
const CREDENTIALS = { email: 'mobile@example.test', password: 'correct-horse-battery' }
let stub: ChildProcess
let base: string

beforeAll(async () => {
  stub = spawn(process.execPath, [resolve(__dirname, '../../../../scripts/testing/mobile-stub-api.mjs')], {
    stdio: ['ignore', 'pipe', 'inherit']
  })
  base = await new Promise<string>((ready, reject) => {
    stub.once('error', reject)
    stub.stdout?.once('data', (line: Buffer) => ready((JSON.parse(line.toString()) as { base: string }).base))
  })
})

afterAll(() => {
  stub.kill('SIGTERM')
})

describe('mobile e2e stand-in server, driven by the real sign-in client', () => {
  it('signs in, keeps the session cookie, picks the workspace and sends the cookie to the REST API', async () => {
    const { authClient, auth } = clients(base)
    const assets = async () => {
      const cookie = await auth.getAccessToken()
      return fetch(`${base}/api/v1/organizations/${ORGANIZATION}/assets`, {
        headers: cookie ? { [auth.headerName]: auth.format(cookie) } : {}
      })
    }

    expect(await authClient.getSession()).toBeNull()
    expect((await assets()).status).toBe(401)

    await authClient.signIn.email(CREDENTIALS)
    expect(await authClient.getCookie()).toContain('postfly.session_token=')

    // The same steps as resolveWorkspace in the app: no active workspace yet, so take the first.
    const before = (await authClient.getSession()) as unknown as { session: { activeOrganizationId: string | null } }
    expect(before.session.activeOrganizationId).toBeNull()
    const organizations = (await authClient.organization.list({})) as unknown as Array<{ id: string }>
    expect(organizations.map(organization => organization.id)).toEqual([ORGANIZATION])
    await authClient.organization.setActive({ organizationId: ORGANIZATION })
    const after = (await authClient.getSession()) as unknown as { session: { activeOrganizationId: string | null } }
    expect(after.session.activeOrganizationId).toBe(ORGANIZATION)

    const listed = await assets()
    expect(listed.status).toBe(200)
    expect(((await listed.json()) as { data: { items: unknown[] } }).data.items).toHaveLength(6)

    await authClient.signOut()
    expect(await authClient.getCookie()).toBe('')
    expect(await authClient.getSession()).toBeNull()
    expect((await assets()).status).toBe(401)
  })

  it('refuses a wrong password and stores no cookie', async () => {
    const { authClient } = clients(base)

    await expect(authClient.signIn.email({ ...CREDENTIALS, password: 'wrong' })).rejects.toBeDefined()
    expect(await authClient.getCookie()).toBe('')
  })
})

describe('sessionCookieAuth', () => {
  it('puts the stored cookie unchanged in the Cookie header', async () => {
    const auth = sessionCookieAuth(async () => 'postfly.session_token=abc; postfly.session_data=xyz')

    expect(auth.headerName).toBe('Cookie')
    const cookie = await auth.getAccessToken()
    expect(cookie).toBe('postfly.session_token=abc; postfly.session_data=xyz')
    expect(auth.format(cookie ?? '')).toBe('postfly.session_token=abc; postfly.session_data=xyz')
  })

  it('sends nothing while signed out', async () => {
    expect(await sessionCookieAuth(async () => '').getAccessToken()).toBeUndefined()
  })
})
