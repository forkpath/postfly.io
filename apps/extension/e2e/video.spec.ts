import type { BrowserContext, Page } from '@playwright/test'

import { expect, test } from './fixtures'
import { ORIGIN, StubServer } from './stub-server'

const server = new StubServer()
const TOKEN = 'extension-session-token'
/** The pretend video site is the stub's own origin, which the test build may already reach. */
const rule = (pages: string[]) => ({ site: 'youtube', hosts: ['127.0.0.1'], pages, player: 'video.player' })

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
  await context.route('**/api/auth/**', route => route.continue())
})

const worker = (context: BrowserContext) => context.serviceWorkers()[0]
const signIn = (context: BrowserContext) =>
  worker(context).evaluate(token => chrome.storage.local.set({ authToken: token }), TOKEN)
/**
 * The extension uses the server's answer for five minutes before asking again. A test cannot wait
 * that long, so it forgets the answer; what the extension then does with a new one is the shipped code.
 */
const forgetSites = (context: BrowserContext) =>
  worker(context).evaluate(() => chrome.storage.local.remove('videoSites'))
const banner = (page: Page) => page.locator('#postfly-video-banner [role="region"]')
const notice = (page: Page) => page.locator('#postfly-capture-toast [data-tone]')
const asked = () => server.requests('/api/v1/video-sites').length

test('@m1.3 C-1.4 asks for the video sites only as optional permissions', async ({ context }) => {
  const manifest = await worker(context).evaluate(() => chrome.runtime.getManifest())
  const optional = (manifest as { optional_host_permissions?: string[] }).optional_host_permissions ?? []
  expect(optional).toEqual(
    expect.arrayContaining(['*://*.youtube.com/*', '*://*.bilibili.com/*', '*://*.xiaohongshu.com/*', '*://x.com/*'])
  )
  expect(JSON.stringify(manifest.host_permissions)).not.toMatch(/youtube|bilibili|xiaohongshu|twitter|x\.com/)
  expect(manifest.permissions).not.toContain('tabs')
})

test('@m1.3 C-1.4 A7 shows no banner and no popup section while every site is switched off', async ({
  context,
  extensionId
}) => {
  await signIn(context)
  const page = await context.newPage()
  await page.goto(`${ORIGIN}/watch/1`)
  await expect.poll(asked).toBeGreaterThan(0)
  await page.waitForTimeout(1_500)
  await expect(banner(page)).toHaveCount(0)

  const popup = await context.newPage()
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)
  await expect(popup.getByTestId('popup-signed-in')).toBeVisible()
  await expect(popup.getByTestId('popup-video-sites')).toHaveCount(0)
})

test("@m1.3 C-1.4 A8 shows the banner where the server's rule says, and follows a changed rule without a new build", async ({
  context,
  extensionId
}) => {
  await signIn(context)
  server.videoSites.push(rule(['^/watch/']))
  await forgetSites(context)

  const page = await context.newPage()
  await page.goto(`${ORIGIN}/watch/1`)
  await expect(banner(page)).toBeVisible()
  await expect(banner(page)).toContainText('Save this video to Postfly')
  await expect(banner(page)).toContainText('Only save content you own or have permission to use.')

  // The right address without a player, and another page of the site: nothing is offered.
  await page.goto(`${ORIGIN}/watch/about`)
  await page.waitForTimeout(1_500)
  await expect(banner(page)).toHaveCount(0)
  await page.goto(`${ORIGIN}/clip/2`)
  await page.waitForTimeout(1_000)
  await expect(banner(page)).toHaveCount(0)

  // The site moves its videos to /clip/. Only the server's rule changes.
  server.videoSites.splice(0, 1, rule(['^/clip/\\d+']))
  await forgetSites(context)
  await page.reload()
  await expect(banner(page)).toBeVisible()
  await page.goto(`${ORIGIN}/watch/1`)
  await page.waitForTimeout(1_000)
  await expect(banner(page)).toHaveCount(0)

  // These sites change pages without reloading: the banner follows the address.
  await page.goto(`${ORIGIN}/clip/3`)
  await expect(banner(page)).toBeVisible()
  await page.evaluate(() => history.pushState(null, '', '/feed'))
  await expect(banner(page)).toHaveCount(0)

  // The popup lists the site and offers to allow it. (The test build reaches the pretend site over
  // http on one port only, which is less than the whole site the popup asks the browser about.)
  const popup = await context.newPage()
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)
  await expect(popup.getByTestId('popup-video-site-youtube')).toContainText('YouTube')
  await expect(popup.getByTestId('popup-video-allow-youtube')).toBeVisible()
})

test('@m1.3 C-1.4 "Save video" asks the server to download the page\'s video, filed as the popup says', async ({
  context
}) => {
  await signIn(context)
  server.videoSites.push(rule(['^/watch/']))
  server.projects.push({ id: '6f1d1f0e-4c0f-4d55-9a53-3b0c7b3f9a01', name: 'Talks' })
  await forgetSites(context)
  await worker(context).evaluate(target => chrome.storage.local.set({ captureTarget: target }), {
    organizationId: '0b9f7c58-6c58-4c53-9d36-0d3a0a6a4a11',
    projectId: '6f1d1f0e-4c0f-4d55-9a53-3b0c7b3f9a01',
    tagIds: []
  })

  const page = await context.newPage()
  await page.goto(`${ORIGIN}/watch/7`)
  await page.locator('#postfly-video-banner [data-action="save"]').click()

  await expect(notice(page)).toContainText('Postfly is downloading this video')
  await expect(banner(page)).toHaveCount(0)
  expect(server.videos).toHaveLength(1)
  expect(server.videos[0]).toMatchObject({
    url: `${ORIGIN}/watch/7`,
    sourceTitle: 'Harbor at dawn /watch/7',
    projectId: '6f1d1f0e-4c0f-4d55-9a53-3b0c7b3f9a01'
  })
  expect(server.videos[0]?.['id']).toMatch(/^[0-9a-f-]{36}$/)

  // "Not now" takes the banner away and sends nothing.
  await page.goto(`${ORIGIN}/watch/8`)
  await page.locator('#postfly-video-banner [data-action="dismiss"]').click()
  await expect(banner(page)).toHaveCount(0)
  expect(server.videos).toHaveLength(1)
})

test('@m1.3 C-1.4 tells the person when the site was switched off after the banner was shown', async ({ context }) => {
  await signIn(context)
  server.videoSites.push(rule(['^/watch/']))
  await forgetSites(context)
  const page = await context.newPage()
  await page.goto(`${ORIGIN}/watch/9`)
  await expect(banner(page)).toBeVisible()

  server.videoSites.length = 0
  await page.locator('#postfly-video-banner [data-action="save"]').click()
  await expect(notice(page)).toContainText("Postfly can't save the video from this page.")
  expect(server.videos).toEqual([])
})
