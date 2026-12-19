import type { BrowserContext, Page } from '@playwright/test'

import { expect, test } from './fixtures'
import {
  GALLERY_TITLE,
  GALLERY_URL,
  IMAGE_URL,
  LOCAL_IMAGE_URL,
  MISSING_IMAGE_URL,
  ORIGIN,
  StubServer
} from './stub-server'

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

/**
 * Chooses "Save image to Postfly" for an image on the gallery page. The browser's own context menu
 * cannot be driven from a test, so the click event the browser would send is handed to the real
 * background worker; everything after that (reading the image in the page, the upload, the
 * notices) is the shipped code.
 */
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

const signIn = (context: BrowserContext) =>
  worker(context).evaluate(token => chrome.storage.local.set({ authToken: token }), TOKEN)
const badge = (context: BrowserContext) => worker(context).evaluate(() => chrome.action.getBadgeText({}))
const notice = (page: Page) => page.locator('#postfly-capture-toast [data-tone]')

test('@m1.3 C-1.1 adds "Save image to Postfly" to the image context menu without asking for every site', async ({
  context,
  extensionId
}) => {
  expect(extensionId).toBeTruthy()
  const manifest = await worker(context).evaluate(() => chrome.runtime.getManifest())
  expect(manifest.permissions).toEqual(expect.arrayContaining(['contextMenus', 'scripting', 'activeTab']))
  expect(JSON.stringify([manifest.host_permissions, manifest.content_scripts ?? []])).not.toContain('<all_urls>')
  // Updating a menu item that does not exist is refused, so this proves the item is there.
  await expect
    .poll(() =>
      worker(context).evaluate(() =>
        chrome.contextMenus.update('postfly-save-image', {}).then(
          () => 'present',
          () => 'missing'
        )
      )
    )
    .toBe('present')
})

test('@m1.3 C-1.1 saves the original image with the page address and title as its source', async ({
  context,
  page
}, testInfo) => {
  await signIn(context)
  await page.goto(GALLERY_URL)
  await expect(page.locator('#photo')).toBeVisible()

  await chooseSaveImage(context, IMAGE_URL)

  await expect(notice(page)).toHaveText('Saved to Postfly')
  await expect(notice(page)).toHaveAttribute('data-tone', 'success')
  await testInfo.attach('saved-notice', { body: await page.screenshot(), contentType: 'image/png' })

  expect(server.stored).toHaveLength(1)
  const [stored] = server.stored
  // Byte for byte the file the site serves (64×48), not the 320×240 it is drawn at.
  expect(stored?.bytes.equals(server.image)).toBe(true)
  expect(stored?.request).toEqual({
    filename: 'coast.png',
    mime: 'image/png',
    sizeBytes: server.image.length,
    source: 'extension',
    sourceUrl: GALLERY_URL,
    sourceTitle: GALLERY_TITLE
  })
  const apiCalls = server.seen.filter(request => request.path.startsWith('/api/v1/'))
  expect(apiCalls.length).toBeGreaterThan(0)
  expect(apiCalls.filter(request => request.authorization !== `Bearer ${TOKEN}`)).toEqual([])
  expect(apiCalls.filter(request => request.cookie !== undefined)).toEqual([])
  expect(await badge(context)).toBe('')
})

test('@m1.3 C-1.6 keeps an image saved while signed out and adds it to the library after sign-in', async ({
  context,
  page
}, testInfo) => {
  await page.goto(GALLERY_URL)
  const opened = context.waitForEvent('page')

  await chooseSaveImage(context, IMAGE_URL)

  await expect(notice(page)).toContainText('Sign in to Postfly to finish saving')
  await testInfo.attach('sign-in-notice', { body: await page.screenshot(), contentType: 'image/png' })
  const approval = await opened
  await approval.waitForLoadState()
  expect(new URL(approval.url()).pathname).toMatch(/^\/auth\/device\//)
  await expect.poll(() => badge(context)).toBe('1')
  expect(server.stored).toEqual([])

  await approval.locator('#approve').click()

  await expect.poll(() => server.stored.length).toBe(1)
  expect(server.stored[0]?.bytes.equals(server.image)).toBe(true)
  expect(server.stored[0]?.request).toMatchObject({
    source: 'extension',
    sourceUrl: GALLERY_URL,
    sourceTitle: GALLERY_TITLE
  })
  await expect.poll(() => badge(context)).toBe('')
})

test('@m1.3 C-1.1 keeps the image during an outage and saves it with the next one', async ({ context, page }) => {
  await signIn(context)
  await page.goto(GALLERY_URL)
  server.uploadsDown = true

  await chooseSaveImage(context, IMAGE_URL)

  await expect(notice(page)).toContainText("can't be reached right now")
  await expect.poll(() => badge(context)).toBe('1')
  expect(server.stored).toEqual([])

  server.uploadsDown = false
  await chooseSaveImage(context, IMAGE_URL)

  await expect(notice(page)).toHaveText('Saved to Postfly')
  await expect.poll(() => server.stored.length).toBe(2)
  await expect.poll(() => badge(context)).toBe('')
})

test('@m1.3 C-1.1 asks the server to download an image the page cannot read', async ({ context, page }) => {
  await signIn(context)
  await page.goto(GALLERY_URL)

  await chooseSaveImage(context, MISSING_IMAGE_URL)

  await expect(notice(page)).toContainText('Postfly is fetching this image for you')
  await expect(notice(page)).toHaveAttribute('data-tone', 'success')
  expect(server.ingested).toEqual([
    {
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      url: MISSING_IMAGE_URL,
      sourceUrl: GALLERY_URL,
      sourceTitle: GALLERY_TITLE
    }
  ])
  const [asked] = server.seen.filter(request => request.path.endsWith('/ingest/image'))
  expect(asked?.authorization).toBe(`Bearer ${TOKEN}`)
  expect(server.stored).toEqual([])
  await expect.poll(() => badge(context)).toBe('')
})

test('@m1.3 C-1.1 C-1.6 keeps a download request made while signed out and sends it once after sign-in', async ({
  context,
  page
}) => {
  await page.goto(GALLERY_URL)

  await chooseSaveImage(context, MISSING_IMAGE_URL)

  await expect.poll(() => badge(context)).toBe('1')
  expect(server.ingested).toEqual([])

  await signIn(context)

  await expect.poll(() => server.ingested.length).toBe(1)
  expect(server.ingested[0]).toMatchObject({ url: MISSING_IMAGE_URL, sourceUrl: GALLERY_URL })
  await expect.poll(() => badge(context)).toBe('')
})

test('@m1.3 C-1.1 says so when the image cannot be read and is not on the web, and saves nothing', async ({
  context,
  page
}) => {
  await signIn(context)
  await page.goto(GALLERY_URL)

  await chooseSaveImage(context, LOCAL_IMAGE_URL)

  await expect(notice(page)).toHaveText("Postfly couldn't read this image from the page.")
  await expect(notice(page)).toHaveAttribute('data-tone', 'problem')
  expect(server.stored).toEqual([])
  expect(server.ingested).toEqual([])
  // The list of video sites is asked for on any page the extension can see; nothing else is sent.
  const sent = server.seen.filter(request => request.path.startsWith('/api/v1/'))
  expect(sent.filter(request => request.path !== '/api/v1/video-sites')).toEqual([])
})

/** Chooses "Save page to Postfly" or "Save selection to Postfly", the same way as `chooseSaveImage`. */
async function chooseClip(context: BrowserContext, menuItemId: 'postfly-save-page' | 'postfly-save-selection') {
  await worker(context).evaluate(
    async ({ menuItemId, pageUrl }) => {
      const [tab] = await chrome.tabs.query({ url: pageUrl })
      const clicked = chrome.contextMenus.onClicked as unknown as { dispatch(info: unknown, tab: unknown): void }
      clicked.dispatch({ menuItemId, pageUrl, frameId: 0 }, tab)
    },
    { menuItemId, pageUrl: GALLERY_URL }
  )
}

test('@m1.3 C-1.3 adds "Save page" and "Save selection" to the context menu', async ({ context }) => {
  for (const id of ['postfly-save-page', 'postfly-save-selection']) {
    await expect
      .poll(() =>
        worker(context).evaluate(
          menuId =>
            chrome.contextMenus.update(menuId, {}).then(
              () => 'present',
              () => 'missing'
            ),
          id
        )
      )
      .toBe('present')
  }
})

test('@m1.3 C-1.3 M1.3-A5 saves the page as a still snapshot: full addresses, no scripts, the page as its source', async ({
  context,
  page
}, testInfo) => {
  await signIn(context)
  await page.goto(GALLERY_URL)

  await chooseClip(context, 'postfly-save-page')

  await expect(notice(page)).toContainText('It will show up as a document in a moment')
  await expect(notice(page)).toHaveAttribute('data-tone', 'success')
  await testInfo.attach('clipped-notice', { body: await page.screenshot(), contentType: 'image/png' })

  expect(server.stored).toHaveLength(1)
  const [stored] = server.stored
  const html = stored?.bytes.toString('utf8') ?? ''
  expect(stored?.request).toEqual({
    filename: `${GALLERY_TITLE}.html`,
    mime: 'text/html',
    sizeBytes: stored?.bytes.length,
    source: 'extension',
    sourceUrl: GALLERY_URL,
    sourceTitle: GALLERY_TITLE
  })
  expect(html).toContain('<meta name="postfly-clip" content="page">')
  expect(html).toContain(`<title>${GALLERY_TITLE}</title>`)
  expect(html).toContain('<h1>Coast</h1>')
  expect(html).toContain(`src="${ORIGIN}/img/coast.png"`)
  expect(html).toContain(`href="${ORIGIN}/page/gallery#map"`)
  expect(html).toContain('Bring water.')
  for (const forbidden of ['<script', '__pageScriptRan', 'onclick', '__clicked', 'postfly-capture-toast']) {
    expect(html, forbidden).not.toContain(forbidden)
  }
  // The page keeps working: taking the snapshot changed nothing in it.
  expect(await page.locator('#aside').getAttribute('onclick')).not.toBeNull()
  const apiCalls = server.seen.filter(request => request.path.startsWith('/api/v1/'))
  expect(apiCalls.filter(request => request.authorization !== `Bearer ${TOKEN}`)).toEqual([])
  expect(await badge(context)).toBe('')
})

test('@m1.3 C-1.3 saves only what is selected', async ({ context, page }) => {
  await signIn(context)
  await page.goto(GALLERY_URL)
  await page.locator('#note').selectText()

  await chooseClip(context, 'postfly-save-selection')

  await expect(notice(page)).toContainText('It will show up as a document in a moment')
  expect(server.stored).toHaveLength(1)
  const html = server.stored[0]?.bytes.toString('utf8') ?? ''
  expect(html).toContain('<meta name="postfly-clip" content="selection">')
  expect(html).toContain('The path follows the cliff for')
  expect(html).toContain(`href="${ORIGIN}/page/gallery#map"`)
  expect(html).not.toContain('Bring water.')
  expect(html).not.toContain('coast.png')
})

test('@m1.3 C-1.3 C-1.6 keeps a clip made while signed out and uploads it after sign-in', async ({ context, page }) => {
  await page.goto(GALLERY_URL)

  await chooseClip(context, 'postfly-save-page')

  await expect(notice(page)).toContainText('Sign in to Postfly to finish saving')
  await expect.poll(() => badge(context)).toBe('1')
  expect(server.stored).toEqual([])

  await signIn(context)

  await expect.poll(() => server.stored.length).toBe(1)
  expect(server.stored[0]?.request).toMatchObject({ mime: 'text/html', sourceUrl: GALLERY_URL })
  await expect.poll(() => badge(context)).toBe('')
})

test('@m1.3 C-1.3 says so when nothing is selected, and saves nothing', async ({ context, page }) => {
  await signIn(context)
  await page.goto(GALLERY_URL)

  await chooseClip(context, 'postfly-save-selection')

  await expect(notice(page)).toHaveText("Postfly couldn't read this page.")
  await expect(notice(page)).toHaveAttribute('data-tone', 'problem')
  expect(server.stored).toEqual([])
})
