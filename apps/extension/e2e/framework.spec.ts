import { expect, test } from './fixtures'

for (const name of ['options', 'sidepanel', 'newtab', 'tabs']) {
  test(`${name} starts, talks to its background worker and survives reload`, async ({
    page,
    extensionId
  }, testInfo) => {
    await page.goto(`chrome-extension://${extensionId}/${name}.html`)
    await expect(page.locator('main code')).toHaveText(`app/${name}`)
    await page.reload()
    await expect(page.locator('main code')).toHaveText(`app/${name}`)
    await testInfo.attach(name, { body: await page.screenshot(), contentType: 'image/png' })
  })
}

test('storage persists across extension page reloads', async ({ context, page, extensionId }) => {
  await page.goto(`chrome-extension://${extensionId}/popup.html`)
  await context.serviceWorkers()[0].evaluate(async () => {
    await chrome.storage.local.set({ frameworkMarker: 'isolated-profile' })
  })
  await page.reload()
  expect(await page.evaluate(async () => (await chrome.storage.local.get('frameworkMarker')).frameworkMarker)).toBe(
    'isolated-profile'
  )
})

test('popup asks signed-out visitors to sign in', async ({ page, extensionId }, testInfo) => {
  await page.goto(`chrome-extension://${extensionId}/popup.html`)
  await expect(page.getByTestId('popup-sign-in')).toBeEnabled()
  await expect(page.getByTestId('popup-recent-empty')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('popup-sign-in')).toBeVisible()
  await testInfo.attach('popup-signed-out', { body: await page.screenshot(), contentType: 'image/png' })
})

test('popup shows the empty recent saves list while its own session is valid', async ({
  context,
  page,
  extensionId
}, testInfo) => {
  const now = new Date().toISOString()
  // Same boundary as the fixture: only the auth HTTP response is replaced.
  await context.route('**/api/auth/get-session', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        session: {
          id: 'session-1',
          userId: 'user-1',
          token: 'token',
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          createdAt: now,
          updatedAt: now
        },
        user: {
          id: 'user-1',
          name: 'Mina',
          email: 'mina@example.test',
          emailVerified: true,
          createdAt: now,
          updatedAt: now
        }
      })
    })
  )
  const organizationId = '0b9f7c58-6c58-4c53-9d36-0d3a0a6a4a11'
  const answer = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  await context.route('**/api/auth/organization/list', route => route.fulfill(answer([{ id: organizationId }])))
  await context.route('**/api/auth/organization/set-active', route => route.fulfill(answer({ id: organizationId })))
  await context.route(`**/api/v1/organizations/${organizationId}/**`, route =>
    route.fulfill(answer({ items: [], nextCursor: null }))
  )
  await page.goto(`chrome-extension://${extensionId}/popup.html`)
  await page.evaluate(() => chrome.storage.local.set({ authToken: 'token' }))
  await expect(page.getByTestId('popup-recent-empty')).toBeVisible()
  await expect(page.getByTestId('popup-project')).toHaveValue('')
  await expect(page.getByTestId('popup-open-library')).toHaveAttribute('href', /\/library$/)
  await expect(page.getByTestId('popup-sign-in')).toHaveCount(0)
  await testInfo.attach('popup-signed-in', { body: await page.screenshot(), contentType: 'image/png' })
})
