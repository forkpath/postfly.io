import { createHash, randomBytes } from 'node:crypto'
import type { APIRequestContext } from '@playwright/test'

import { expect, test } from '@playwright/test'

/* eslint-disable playwright/no-skipped-test -- needs a seeded account and the engine */

const apiBaseURL = process.env['E2E_API_BASE_URL'] ?? 'http://localhost:8000'
const ownerEmail = process.env['E2E_OWNER_EMAIL']
const ownerPassword = process.env['E2E_OWNER_PASSWORD']
const origin = new URL(process.env['BASE_URL'] ?? apiBaseURL).origin

/** What the desktop app keeps to itself (verifier) and what it puts in the page address. */
function attempt() {
  const verifier = randomBytes(32).toString('base64url')
  const state = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, state, path: `/auth/desktop?state=${state}&code_challenge=${challenge}` }
}

/** Reads the one-time code out of the link the page hands to the desktop app. */
function codeOf(link: string | null, state: string): string {
  expect(link).toMatch(/^postfly:\/\/auth\/callback#token=[\w-]+$/)
  const token = (link ?? '').split('#token=')[1] ?? ''
  const payload = JSON.parse(Buffer.from(token, 'base64url').toString()) as { identifier: string; state: string }
  expect(payload.state).toBe(state)
  return payload.identifier
}

/** What the desktop app does with the code: it has no browser cookies, only its own secret. */
async function exchange(desktop: APIRequestContext, code: string, state: string, verifier: string) {
  return desktop.post(`${apiBaseURL}/api/auth/electron/token`, {
    headers: { Origin: origin },
    data: { token: code, state, code_verifier: verifier }
  })
}

test.describe('@m1.1 desktop sign-in through the browser', () => {
  test.skip(!ownerEmail || !ownerPassword, 'E2E owner credentials are required')

  test('signing in on the web and continuing gives the desktop app a session of its own', async ({
    page,
    playwright
  }) => {
    const { verifier, state, path } = attempt()

    // Signed out: the page sends the person to the web sign-in and brings them back.
    await page.goto(path)
    await page.getByTestId('desktop-sign-in-first').click()
    await page.locator('input[type=email]').fill(ownerEmail ?? '')
    await page.locator('input[type=password]').fill(ownerPassword ?? '')
    await page.locator('button[type=submit]').click()

    await expect(page.getByTestId('desktop-confirm')).toBeVisible()
    await expect(page.getByTestId('desktop-confirm')).toContainText(ownerEmail ?? '')
    await page.screenshot({ path: test.info().outputPath('desktop-confirm.png') })
    await page.getByTestId('desktop-continue').click()
    await expect(page.getByTestId('desktop-handed')).toBeVisible()
    const code = codeOf(await page.getByTestId('desktop-open-again').getAttribute('href'), state)

    // The desktop app has no cookies of its own: a separate, empty request context stands in for it.
    const desktop = await playwright.request.newContext()
    const stolen = await playwright.request.newContext()
    const exchanged = await exchange(desktop, code, state, verifier)
    expect(exchanged.ok(), `exchange: ${exchanged.status()} ${await exchanged.text()}`).toBe(true)
    const session = await desktop.get(`${apiBaseURL}/api/auth/get-session`)
    expect(((await session.json()) as { user?: { email?: string } } | null)?.user?.email).toBe(ownerEmail)

    // The link alone is worth nothing afterwards, and nothing without the app's secret.
    expect((await exchange(stolen, code, state, verifier)).status()).toBe(404)
    const next = attempt()
    // A new tab: the first one may be showing the browser's own "open the app?" prompt.
    const tab = await page.context().newPage()
    await tab.goto(next.path)
    await tab.getByTestId('desktop-continue').click()
    const nextCode = codeOf(await tab.getByTestId('desktop-open-again').getAttribute('href'), next.state)
    expect((await exchange(stolen, nextCode, next.state, verifier)).status()).toBe(400)

    await desktop.dispose()
    await stolen.dispose()
  })

  test('an address without a usable attempt offers nothing to continue', async ({ page }) => {
    await page.goto('/auth/desktop?state=short&code_challenge=short')
    await expect(page.getByTestId('desktop-invalid')).toBeVisible()
    await expect(page.getByTestId('desktop-continue')).toHaveCount(0)
  })
})
