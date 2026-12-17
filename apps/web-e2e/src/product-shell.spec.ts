import type { APIRequestContext } from '@playwright/test'

import { expect, test } from '@playwright/test'

/* eslint-disable playwright/no-skipped-test -- needs a seeded account, the engine and object storage */

const apiBaseURL = process.env['E2E_API_BASE_URL'] ?? 'http://localhost:8000'
const ownerEmail = process.env['E2E_OWNER_EMAIL']
const ownerPassword = process.env['E2E_OWNER_PASSWORD']

async function signIn(request: APIRequestContext) {
  const response = await request.post(`${apiBaseURL}/api/auth/sign-in/email`, {
    headers: { Origin: new URL(process.env['BASE_URL'] ?? apiBaseURL).origin },
    data: { email: ownerEmail, password: ownerPassword, rememberMe: false }
  })
  expect(response.ok(), `sign in: ${response.status()} ${await response.text()}`).toBe(true)
}

// 1×1 PNG：足够走完整条上传链路，又不依赖仓库外的素材。
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
)

test.describe('product shell', () => {
  test.skip(!ownerEmail || !ownerPassword, 'E2E owner credentials are required')

  test('navigates the five sections and shows an empty state for the ones not built yet', async ({ page }) => {
    await signIn(page.request)
    await page.goto('/home')
    const navigation = page.getByRole('navigation', { name: 'Main navigation' }).first()
    await expect(navigation.getByRole('link')).toHaveText(['Home', 'Library', 'Studio', 'Radar', 'Publish'])
    await expect(navigation.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')

    for (const [name, heading] of [
      ['Studio', 'Create in Studio'],
      ['Radar', 'Nothing on Radar yet'],
      ['Publish', 'Nothing scheduled']
    ] as const) {
      await navigation.getByRole('link', { name }).click()
      await expect(page).toHaveURL(new RegExp(`/${name.toLowerCase()}$`))
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
      await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible()
    }
    await page.screenshot({ path: test.info().outputPath('product-shell-publish.png') })
  })

  // M0-A5：登录后在 Library 上传一张图片，3 秒内列表出现该条目。
  test('uploads an image from Library and lists it within three seconds', async ({ page }) => {
    await signIn(page.request)
    await page.goto('/library')
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible()

    // 资产标题默认取文件名去掉扩展名。
    const title = `e2e-${Date.now()}`
    await page
      .getByTestId('product-upload-input')
      .setInputFiles({ name: `${title}.png`, mimeType: 'image/png', buffer: PNG })
    const card = page.getByTestId('library-grid').getByRole('heading', { name: title, exact: true })
    await expect(card).toBeVisible({ timeout: 3000 })

    // worker 读出尺寸后，卡片从「处理中」变成可用，并显示分辨率。
    const article = page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    await expect(article).toHaveAttribute('data-status', 'ready', { timeout: 15_000 })
    await expect(article).toContainText('Image · 1×1')

    await page.getByRole('button', { name: 'Video', exact: true }).click()
    await expect(card).toBeHidden()
    await page.getByRole('button', { name: 'Video', exact: true }).click()
    await page.getByRole('button', { name: 'Images', exact: true }).click()
    await expect(card).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('library-after-upload.png') })
  })

  test('rejects a file type the library does not accept without calling the server', async ({ page }) => {
    await signIn(page.request)
    await page.goto('/library')
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible()
    let requested = false
    page.on('request', request => {
      if (request.url().includes('/uploads')) requested = true
    })
    await page
      .getByTestId('product-upload-input')
      .setInputFiles({ name: 'archive.zip', mimeType: 'application/zip', buffer: Buffer.from('zip') })
    await expect(page.getByRole('alert')).toContainText("archive.zip isn't a supported file type")
    expect(requested).toBe(false)
  })
})
