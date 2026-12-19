import { randomUUID } from 'node:crypto'
import type { BrowserContext, Page } from '@playwright/test'

import { expect, test } from './fixtures'
import { GALLERY_URL, IMAGE_URL, MISSING_IMAGE_URL, ORGANIZATION_ID, ORIGIN, StubServer } from './stub-server'

const server = new StubServer()
const TOKEN = 'extension-session-token'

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

const worker = (context: BrowserContext) => context.serviceWorkers()[0]
const signIn = (context: BrowserContext) =>
  worker(context).evaluate(token => chrome.storage.local.set({ authToken: token }), TOKEN)
const notice = (page: Page) => page.locator('#postfly-capture-toast [data-tone]')
const storedTarget = (context: BrowserContext) =>
  worker(context).evaluate(async () => (await chrome.storage.local.get('captureTarget'))['captureTarget'] ?? null)

/** The click the browser would send for "Save image to Postfly"; see capture.spec.ts. */
async function chooseSaveImage(context: BrowserContext, srcUrl: string) {
  await worker(context).evaluate(
    async ({ srcUrl, pageUrl }) => {
      const [tab] = await chrome.tabs.query({ url: pageUrl })
      const clicked = chrome.contextMenus.onClicked as unknown as { dispatch(info: unknown, tab: unknown): void }
      clicked.dispatch({ menuItemId: 'postfly-save-image', mediaType: 'image', srcUrl, pageUrl, frameId: 0 }, tab)
    },
    { srcUrl, pageUrl: GALLERY_URL }
  )
}

async function openPopup(context: BrowserContext, extensionId: string): Promise<Page> {
  const popup = await context.newPage()
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)
  return popup
}

const listed = (index: number, type = 'image') => {
  const at = new Date(Date.UTC(2026, 11, 1, 12, 0, 0) - index * 60_000).toISOString()
  return {
    id: randomUUID(),
    type,
    title: `Item ${index + 1}`,
    projectId: null,
    source: 'upload',
    sourceUrl: null,
    sourceTitle: null,
    status: 'ready',
    mime: type === 'doc' ? 'application/vnd.postfly.doc' : 'image/png',
    sizeBytes: 10,
    durationMs: null,
    width: null,
    height: null,
    tagIds: [],
    duplicateOfId: null,
    thumbnailUrl: null,
    deletedAt: null,
    createdBy: 'user-1',
    createdAt: at,
    updatedAt: at
  }
}

test('@m1.3 C-1.5 M1.3-A6 remembers the chosen project and tags and files what is saved next under them', async ({
  context,
  page,
  extensionId
}, testInfo) => {
  const trips = { id: randomUUID(), name: 'Trips' }
  const moodboard = { id: randomUUID(), name: 'Moodboard' }
  const coast = { id: randomUUID(), name: 'coast' }
  server.projects.push(trips, moodboard)
  server.tags.push(coast, { id: randomUUID(), name: 'later' })
  await signIn(context)

  const popup = await openPopup(context, extensionId)
  await expect(popup.getByTestId('popup-project')).toHaveValue('')
  await expect(popup.getByTestId('popup-project').locator('option')).toHaveText(['No project', 'Trips', 'Moodboard'])
  await popup.getByTestId('popup-project').selectOption(moodboard.id)
  await popup.getByRole('button', { name: 'coast' }).click()
  await popup.getByTestId('popup-new-tag').fill('Reference')
  await popup.getByTestId('popup-add-tag').click()
  await expect(popup.getByRole('button', { name: 'Reference' })).toHaveAttribute('aria-pressed', 'true')
  const reference = server.tags.find(tag => tag.name === 'Reference')
  expect(reference).toBeTruthy()
  await testInfo.attach('popup-target', { body: await popup.screenshot(), contentType: 'image/png' })

  // Closing and reopening the popup keeps the choice.
  await popup.reload()
  await expect(popup.getByTestId('popup-project')).toHaveValue(moodboard.id)
  await expect(popup.getByRole('button', { name: 'coast' })).toHaveAttribute('aria-pressed', 'true')
  await expect(popup.getByRole('button', { name: 'Reference' })).toHaveAttribute('aria-pressed', 'true')
  await expect(popup.getByRole('button', { name: 'later' })).toHaveAttribute('aria-pressed', 'false')
  expect(await storedTarget(context)).toEqual({
    organizationId: ORGANIZATION_ID,
    projectId: moodboard.id,
    tagIds: [coast.id, reference?.id]
  })

  await page.goto(GALLERY_URL)
  await page.bringToFront()
  await chooseSaveImage(context, IMAGE_URL)
  await expect(notice(page)).toHaveText('Saved to Postfly')
  expect(server.stored[0]?.request).toMatchObject({ projectId: moodboard.id, tagIds: [coast.id, reference?.id] })

  // An image the server downloads is filed the same way.
  await chooseSaveImage(context, MISSING_IMAGE_URL)
  await expect.poll(() => server.ingested.length).toBe(1)
  expect(server.ingested[0]).toMatchObject({ projectId: moodboard.id, tagIds: [coast.id, reference?.id] })
})

test('@m1.3 C-1.5 M1.3-A6 lists the 10 newest items of the library, the same list the web Home shows', async ({
  context,
  page,
  extensionId
}, testInfo) => {
  server.assets.push(...Array.from({ length: 12 }, (_, index) => listed(index, index === 1 ? 'doc' : 'image')))
  const before = server.assets.map(asset => asset['title'])
  await signIn(context)

  const popup = await openPopup(context, extensionId)
  const items = popup.getByTestId('popup-recent').locator('li')
  await expect(items).toHaveCount(10)
  await expect(items.locator('a span.font-medium')).toHaveText(before.slice(0, 10) as string[])
  await expect(items.nth(0).locator('a')).toHaveAttribute('href', `${ORIGIN}/library?asset=${server.assets[0]?.['id']}`)
  await expect(items.nth(1).locator('a')).toHaveAttribute('href', `${ORIGIN}/studio/${server.assets[1]?.['id']}`)
  await expect(popup.getByTestId('popup-open-library')).toHaveAttribute('href', `${ORIGIN}/library`)
  // The same request as the web Home, only for ten.
  const asked = server.seen.filter(request => request.path.endsWith('/assets'))
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.filter(request => request.authorization !== `Bearer ${TOKEN}`)).toEqual([])

  // What is saved while the popup is open shows up at the top.
  await page.goto(GALLERY_URL)
  await page.bringToFront()
  await chooseSaveImage(context, IMAGE_URL)
  await expect(notice(page)).toHaveText('Saved to Postfly')
  await expect(items.nth(0).locator('a span.font-medium')).toHaveText('coast.png')
  await expect(items.nth(0)).toHaveAttribute('data-status', 'processing')
  await expect(items).toHaveCount(10)
  await testInfo.attach('popup-recent', { body: await popup.screenshot(), contentType: 'image/png' })
})

test('@m1.3 C-1.5 saves unfiled when the remembered project was deleted on the web, and tells how many wait', async ({
  context,
  page,
  extensionId
}) => {
  const trips = { id: randomUUID(), name: 'Trips' }
  server.projects.push(trips)
  await signIn(context)
  const popup = await openPopup(context, extensionId)
  await popup.getByTestId('popup-project').selectOption(trips.id)
  await expect.poll(() => storedTarget(context)).toMatchObject({ projectId: trips.id })
  await popup.close()

  // Deleted on the web while the popup is closed: the background worker still remembers it.
  server.projects.length = 0
  await page.goto(GALLERY_URL)
  await chooseSaveImage(context, IMAGE_URL)
  await expect(notice(page)).toHaveText('Saved to Postfly')
  expect(server.stored).toHaveLength(1)
  expect(server.stored[0]?.request).not.toHaveProperty('projectId')
  expect(await storedTarget(context)).toBeNull()

  server.uploadsDown = true
  await chooseSaveImage(context, IMAGE_URL)
  await expect(notice(page)).toHaveAttribute('data-tone', 'progress')
  await expect.poll(() => worker(context).evaluate(() => chrome.action.getBadgeText({}))).toBe('1')
  const reopened = await openPopup(context, extensionId)
  await expect(reopened.getByTestId('popup-project')).toHaveValue('')
  await expect(reopened.getByTestId('popup-waiting')).toHaveText('Waiting to be sent: 1')
})
