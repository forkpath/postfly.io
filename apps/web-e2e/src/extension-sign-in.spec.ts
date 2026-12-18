import type { APIRequest, APIRequestContext } from '@playwright/test'

import { expect, test } from '@playwright/test'

/* eslint-disable playwright/no-skipped-test -- needs a seeded account and the engine */

const apiBaseURL = process.env['E2E_API_BASE_URL'] ?? 'http://localhost:8000'
const ownerEmail = process.env['E2E_OWNER_EMAIL']
const ownerPassword = process.env['E2E_OWNER_PASSWORD']
const origin = new URL(process.env['BASE_URL'] ?? apiBaseURL).origin

const CLIENT_ID = 'postfly-extension'
const GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code'
/** Every answer of the token endpoint that is not a session token. */
const REFUSAL =
  /^(authorization_pending|slow_down|access_denied|expired_token|invalid_grant|invalid_request|status \d+)$/

interface DeviceCode {
  device_code: string
  user_code: string
  interval: number
}

async function signIn(request: APIRequestContext) {
  const response = await request.post(`${apiBaseURL}/api/auth/sign-in/email`, {
    headers: { Origin: origin },
    data: { email: ownerEmail, password: ownerPassword, rememberMe: false }
  })
  expect(response.ok(), `sign in: ${response.status()} ${await response.text()}`).toBe(true)
}

/** What the extension does first: ask for a code pair, with no session at all. */
async function requestCode(request: APIRequestContext): Promise<DeviceCode> {
  const response = await request.post(`${apiBaseURL}/api/auth/device/code`, { data: { client_id: CLIENT_ID } })
  expect(response.ok(), `device code: ${response.status()} ${await response.text()}`).toBe(true)
  return (await response.json()) as DeviceCode
}

/** What the extension keeps doing: ask for the session with its secret half of the pair. */
async function poll(request: APIRequestContext, code: DeviceCode) {
  const response = await request.post(`${apiBaseURL}/api/auth/device/token`, {
    data: { grant_type: GRANT_TYPE, device_code: code.device_code, client_id: CLIENT_ID }
  })
  const body = (await response.json()) as { access_token?: string; error?: string }
  return body.access_token ?? body.error ?? `status ${response.status()}`
}

/**
 * Whose session a token is, asked the way the extension asks: it sends no cookies and keeps none,
 * so every request starts from an empty context.
 */
async function sessionOf(request: APIRequest, token: string): Promise<string | null> {
  const bare = await request.newContext()
  const response = await bare.get(`${apiBaseURL}/api/auth/get-session`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  const body = (await response.json()) as { user?: { email?: string } } | null
  await bare.dispose()
  return body?.user?.email ?? null
}

test.describe('@m1.3 C-1.6 extension sign-in approval on the web', () => {
  test.skip(!ownerEmail || !ownerPassword, 'E2E owner credentials are required')

  test('approving the code gives the extension a session that is listed and can be revoked', async ({
    page,
    playwright
  }) => {
    // The extension has no cookies of its own: a separate, empty request context stands in for it.
    const extension = await playwright.request.newContext()
    const code = await requestCode(extension)
    expect(await poll(extension, code)).toBe('authorization_pending')

    await signIn(page.request)
    await page.goto(`/auth/device/${code.user_code}`)
    await expect(page.getByTestId('device-code')).toHaveText(code.user_code)
    await page.screenshot({ path: test.info().outputPath('device-approval.png') })
    await page.getByTestId('device-approve').click()
    await expect(page.getByTestId('device-approved')).toBeVisible()

    let token = ''
    await expect
      .poll(async () => (token = await poll(extension, code)), {
        intervals: [code.interval * 1000 + 500],
        timeout: 20_000
      })
      .not.toMatch(REFUSAL)

    await page.goto('/user/security')
    const badge = page.getByTestId('session-extension')
    await expect(badge).toHaveCount(1)
    await page.screenshot({ path: test.info().outputPath('sessions-with-extension.png') })

    expect(await sessionOf(playwright.request, token)).toBe(ownerEmail)

    await badge.locator('xpath=ancestor::li').getByRole('button', { name: 'Revoke session' }).click()
    await expect(badge).toHaveCount(0)
    expect(await sessionOf(playwright.request, token)).toBeNull()
    // The browser's own session is untouched.
    await page.reload()
    await expect(page).toHaveURL(/\/user\/security$/)
    await extension.dispose()
  })

  test('denying the code leaves the extension signed out', async ({ page, playwright }) => {
    const extension = await playwright.request.newContext()
    const code = await requestCode(extension)

    await signIn(page.request)
    await page.goto(`/auth/device/${code.user_code}`)
    await page.getByTestId('device-deny').click()
    await expect(page.getByTestId('device-denied')).toBeVisible()

    await expect
      .poll(() => poll(extension, code), { intervals: [code.interval * 1000 + 500], timeout: 20_000 })
      .toBe('access_denied')
    await extension.dispose()
  })

  test('asks a signed-out visitor to sign in first and refuses a code that does not exist', async ({ page }) => {
    await page.goto('/auth/device/NOSUCHCD')
    await expect(page).toHaveURL(/\/auth\/login\?redirectTo=%2Fauth%2Fdevice%2FNOSUCHCD/)

    await signIn(page.request)
    await page.goto('/auth/device/NOSUCHCD')
    await expect(page.getByTestId('device-invalid')).toBeVisible()
    await expect(page.getByTestId('device-approve')).toHaveCount(0)
  })
})
