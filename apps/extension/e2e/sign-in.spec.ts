import type { BrowserContext, Page } from '@playwright/test'

import { expect, test } from './fixtures'
import { SignInServer, USER_CODE } from './sign-in-server'

const server = new SignInServer()

// One port for the whole file: the build is compiled against it.
test.describe.configure({ mode: 'serial' })
test.beforeAll(() => server.start())
test.afterAll(() => server.stop())
test.afterEach(async () => {
  const seen = server.seen.map(({ method, path, authorization }) => ({ method, path, authorization }))
  await test.info().attach('stub-requests', { body: JSON.stringify(seen, null, 2), contentType: 'application/json' })
})
test.beforeEach(async ({ context }) => {
  server.reset()
  // The shared fixture answers every auth request with "signed out"; here they reach the stub API.
  await context.route('**/api/auth/**', route => route.continue())
})

const storedToken = (page: Page) =>
  page.evaluate(async () => (await chrome.storage.local.get('authToken')).authToken ?? null)

async function startSignIn(context: BrowserContext, page: Page, extensionId: string) {
  await page.goto(`chrome-extension://${extensionId}/popup.html`)
  const opened = context.waitForEvent('page')
  await page.getByTestId('popup-sign-in').click()
  const approval = await opened
  await approval.waitForLoadState()
  return approval
}

test('@m1.3 C-1.6 signs in with its own session once the person approves on the web', async ({
  context,
  page,
  extensionId
}, testInfo) => {
  const approval = await startSignIn(context, page, extensionId)
  expect(new URL(approval.url()).pathname).toBe(`/auth/device/${USER_CODE}`)

  await expect(page.getByTestId('popup-user-code')).toHaveText(USER_CODE)
  await expect(page.getByTestId('popup-open-approval')).toHaveAttribute('href', approval.url())
  expect(await storedToken(page)).toBeNull()
  await testInfo.attach('popup-approving', { body: await page.screenshot(), contentType: 'image/png' })

  await approval.locator('#approve').click()

  await expect(page.getByTestId('popup-recent-empty')).toBeVisible()
  await expect(page.getByTestId('popup-sign-in')).toHaveCount(0)
  expect(await storedToken(page)).toBe('extension-session-token')
  expect(JSON.parse(server.requests('/api/auth/device/code')[0]?.body ?? '{}')).toEqual({
    client_id: 'postfly-extension'
  })
  const signedInReads = server
    .requests('/api/auth/get-session')
    .filter(request => request.authorization === 'Bearer extension-session-token')
  expect(signedInReads.length).toBeGreaterThan(0)
  expect(server.seen.filter(request => request.cookie !== undefined)).toEqual([])

  // The session survives closing and reopening the popup.
  await page.reload()
  await expect(page.getByTestId('popup-recent-empty')).toBeVisible()
  await testInfo.attach('popup-signed-in', { body: await page.screenshot(), contentType: 'image/png' })
})

test('@m1.3 C-1.6 returns to signed out when its session is revoked on the web', async ({
  context,
  page,
  extensionId
}) => {
  const approval = await startSignIn(context, page, extensionId)
  await approval.locator('#approve').click()
  await expect(page.getByTestId('popup-recent-empty')).toBeVisible()

  server.revoked = true
  await page.reload()

  await expect(page.getByTestId('popup-sign-in')).toBeVisible()
  await expect.poll(() => storedToken(page)).toBeNull()
})

test('@m1.3 C-1.6 says so when the sign-in is denied, and can be cancelled while waiting', async ({
  context,
  page,
  extensionId
}) => {
  const approval = await startSignIn(context, page, extensionId)
  await approval.locator('#deny').click()

  await expect(page.getByTestId('popup-sign-in-problem')).toBeVisible()
  await expect(page.getByTestId('popup-sign-in')).toBeEnabled()
  expect(await storedToken(page)).toBeNull()

  const second = context.waitForEvent('page')
  server.reset()
  await page.getByTestId('popup-sign-in').click()
  await second
  await expect(page.getByTestId('popup-user-code')).toHaveText(USER_CODE)
  await page.getByTestId('popup-cancel-sign-in').click()
  await expect(page.getByTestId('popup-sign-in')).toBeVisible()
  await expect(page.getByTestId('popup-sign-in-problem')).toHaveCount(0)
})
