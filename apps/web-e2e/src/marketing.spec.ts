import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

/*
 * 营销站点：不需要后端与账号，直接对生产构建的 Web 服务运行。
 * CI 的页面套件用 --grep 'marketing application' 选中这里的全部用例。
 */
// 页面由服务端渲染出正文：等客户端接管（布局打上 data-hydrated）后再操作，避免点在还没接管的按钮上。
async function open(page: Page, path: string) {
  const response = await page.goto(path)
  await expect(page.getByTestId('marketing-layout')).toHaveAttribute('data-hydrated', 'true')
  return response
}

test.describe('marketing application', () => {
  test('landing page presents the product and its interactive sections', async ({ page }) => {
    test.setTimeout(90_000)
    const response = await open(page, '/')
    expect(response?.ok()).toBe(true)
    await expect(page).toHaveTitle(/Postfly/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Save anything.')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Post everywhere.')

    // Hero：支持 WebGL 的浏览器显示 3D 场景，否则显示静态插画，两者必有其一。
    const scene = page.locator('[data-testid="hero-scene"][data-ready="true"]')
    const fallback = page.getByTestId('hero-fallback')
    await expect(scene.or(fallback).first()).toBeVisible({ timeout: 20_000 })
    const hero = page.locator('section').first()
    await expect(hero.getByRole('link', { name: 'Start free' })).toHaveAttribute('href', '/auth/register')
    await expect(hero.getByRole('link', { name: 'Get the apps' })).toHaveAttribute('href', '/download')

    // 目标人群切换
    await page.getByRole('tab', { name: 'Small studio' }).click()
    await expect(page.getByRole('heading', { name: 'Running several accounts for clients' })).toBeVisible()

    // 多端协作演示：点到最后一步，说明文字与手机上的发布结果出现
    const journey = page.locator('#journey')
    await journey.getByRole('button', { name: /Ship it everywhere/ }).click()
    await expect(journey.getByText('Every post is logged with its link')).toBeVisible()
    await expect(journey.getByText('Step 5 of 5')).toBeVisible()
    await journey.getByRole('button', { name: /Spot it on the web/ }).click()
    await expect(journey.getByText('Save video on YouTube, Bilibili, Xiaohongshu and X')).toBeVisible()

    // 首页的套餐预览与问答
    await expect(page.locator('#pricing').getByTestId('price-plus')).toHaveText('$6')
    await page.locator('#faq').getByRole('button', { name: 'Is the Free plan really free?' }).click()
    await expect(page.locator('#faq').getByText('no time limit and no credit card')).toBeVisible()
  })

  test('pricing page separates the three plans and compares them in detail', async ({ page }) => {
    await open(page, '/pricing')
    await expect(page.getByRole('heading', { level: 1, name: 'A plan for every stage of growth' })).toBeVisible()
    await expect(page.getByTestId('price-free')).toHaveText('$0')
    await expect(page.getByTestId('price-plus')).toHaveText('$5')
    await expect(page.getByTestId('price-pro')).toHaveText('$12.50')
    await expect(page.getByTestId('plan-plus').getByText('$60 billed yearly')).toBeVisible()

    await page.getByRole('radio', { name: 'Monthly' }).click()
    await expect(page.getByTestId('price-plus')).toHaveText('$6')
    await expect(page.getByTestId('price-pro')).toHaveText('$15')

    const table = page.getByRole('table', { name: 'Compare plans in detail' })
    await expect(table.getByRole('row', { name: /^Storage/ }).getByRole('cell')).toHaveText(['5 GB', '100 GB', '1 TB'])
    await expect(table.getByRole('row', { name: /^Fastest check/ }).getByRole('cell')).toHaveText([
      '30 minutes',
      '5 minutes',
      '1 minute'
    ])
    await expect(page.getByText('$5 for 4,000 credits')).toBeVisible()
  })

  test('download page introduces every client and the Support menu leads to FAQ and Contact us', async ({ page }) => {
    await open(page, '/download')
    await expect(page.getByRole('heading', { level: 1, name: 'Postfly on every screen you use' })).toBeVisible()
    for (const [client, name, feature] of [
      ['web', 'Web app', 'The drag-and-drop workflow editor'],
      ['desktop', 'Desktop app', 'Watched folders that import new files'],
      ['mobile', 'Mobile app', 'Share to Postfly from any app'],
      ['extension', 'Browser extension', 'Save articles as clean rich text']
    ] as const) {
      const card = page.getByTestId(`client-${client}`)
      await expect(card.getByRole('heading', { level: 2, name })).toBeVisible()
      await expect(card.getByText(feature)).toBeVisible()
    }
    await expect(page.getByTestId('client-web').getByRole('link', { name: 'Open the web app' })).toBeVisible()
    await expect(page.getByTestId('download-macos')).toContainText('Coming soon')

    // Support › FAQ
    const nav = page.getByRole('navigation', { name: 'Main' })
    await nav.getByRole('button', { name: 'Support' }).click()
    await page.getByRole('menuitem', { name: /FAQ/ }).click()
    await expect(page).toHaveURL(/\/support\/faq$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Frequently asked questions' })).toBeVisible()
    await page.getByRole('searchbox', { name: 'Search questions' }).fill('watermark')
    await expect(page.getByRole('status')).toHaveText('No question matches that search.')
    await page.getByRole('searchbox', { name: 'Search questions' }).fill('cancel')
    await expect(page.getByRole('button', { name: 'Can I cancel at any time?' })).toBeVisible()

    // Support › Contact us
    await nav.getByRole('button', { name: 'Support' }).click()
    await page.getByRole('menuitem', { name: /Contact us/ }).click()
    await expect(page).toHaveURL(/\/support\/contact$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Contact us' })).toBeVisible()
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByText('Please enter a valid email address.')).toBeVisible()
  })

  test('old contact address redirects and the pages fit a phone screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, '/contact')
    await expect(page).toHaveURL(/\/support\/contact$/)

    for (const path of ['/', '/pricing', '/download', '/support/faq']) {
      await open(page, path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      )
      expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0)
    }

    await page.getByRole('button', { name: 'Open menu' }).click()
    const menu = page.locator('#marketing-mobile-menu')
    await expect(menu.getByRole('link', { name: 'FAQ' })).toBeVisible()
    await menu.getByRole('link', { name: 'Contact us' }).click()
    await expect(page).toHaveURL(/\/support\/contact$/)
    await expect(menu).toBeHidden()
  })

  test('pages arrive with their content in the server HTML and remember the chosen language', async ({
    page,
    request
  }) => {
    // 搜索引擎与未执行脚本的访客拿到的就是这份 HTML：正文必须已经在里面。
    const expectations: [string, string][] = [
      ['/', 'Post everywhere.'],
      ['/pricing', 'A plan for every stage of growth'],
      ['/download', 'Coming soon'],
      ['/support/faq', 'Frequently asked questions'],
      ['/support/contact', 'contact@misfog.com']
    ]
    for (const [path, text] of expectations) {
      const response = await request.get(path)
      expect(response.ok(), path).toBe(true)
      const html = await response.text()
      expect(html, path).toContain('data-testid="marketing-layout"')
      expect(html, path).toContain(text)
    }

    // 切到中文后刷新：服务端仍先输出英文，接管后恢复访客上次选择的语言，且不产生页面错误。
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await open(page, '/pricing')
    await page
      .getByRole('button', { name: /Switch language/ })
      .first()
      .click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('每个成长阶段都有合适的套餐')
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('每个成长阶段都有合适的套餐')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh')
    expect(errors).toEqual([])
  })
})
