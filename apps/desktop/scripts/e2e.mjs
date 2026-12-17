import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { _electron as electron } from '@playwright/test'

import { startStubApi } from './stub-api.mjs'
import { executable, outputDirectory, packageTest, reportDirectory, testLaunchArgs, until } from './test-utils.mjs'

// 默认测打包后的应用（macOS / Windows）。DESKTOP_E2E_UNPACKAGED=1 时直接运行构建产物，
// 用于在 Linux 上开发时跑同一套界面流程；这时服务端地址在构建时给定：
//   VITE_API_ENDPOINT=http://127.0.0.1:<端口> nx build desktop，再以 DESKTOP_E2E_STUB_PORT=<端口> 运行。
const unpackaged = process.env.DESKTOP_E2E_UNPACKAGED === '1'
const stub = await startStubApi(unpackaged ? Number(process.env.DESKTOP_E2E_STUB_PORT) : 0)
const reports = await reportDirectory('e2e')
const userData = await mkdtemp(path.join(os.tmpdir(), 'postfly-e2e-'))
let app
try {
  if (!unpackaged) packageTest({ DESKTOP_TEST_API_ENDPOINT: stub.base })
  app = await electron.launch({
    ...(unpackaged
      ? { args: ['.', '--no-sandbox', ...testLaunchArgs(userData)] }
      : { executablePath: await executable(outputDirectory()), args: testLaunchArgs(userData) }),
    timeout: 60000
  })
  const page = await app.firstWindow({ timeout: 30000 })
  page.on('pageerror', error => console.error('Renderer error:', error.message))
  page.on('console', message => {
    if (message.type() === 'error') console.error(message.text())
  })

  // ── 未登录：外壳、更新面板、preload 与窗口 IPC ──
  await page.reload()
  await page.getByTestId('updates-open').waitFor()
  await page.waitForURL(/#\/auth\/login/)
  assert.match(page.url(), /^app:\/\/postfly\/index\.html#/)
  await page.reload()
  await page.getByTestId('updates-open').click()
  await page.getByTestId('updates-status').waitFor()
  const state = await page.evaluate(() => window.electronAPI.updates.getState())
  assert.equal(state.status, 'unconfigured')
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  await page.evaluate(() => window.electronAPI.maximize())
  await page.waitForFunction(async () => window.electronAPI.isMaximized())
  await page.evaluate(() => window.electronAPI.unmaximize())
  await page.waitForFunction(async () => !(await window.electronAPI.isMaximized()))
  await page.screenshot({ path: path.join(reports, 'updates.png') })
  await page.keyboard.press('Escape')

  // ── @m1.1 登录页只提供能在应用窗口内完成的方式：没有 Google / GitHub / 通行密钥 / 邮件链接 ──
  await page.reload()
  await page.locator('input[type=password]').waitFor()
  for (const name of [/google/i, /github/i, /passkey/i])
    assert.equal(await page.getByRole('button', { name }).count(), 0, `unexpected sign-in entry ${name}`)
  assert.equal(await page.getByRole('tab', { name: /magic link/i }).count(), 0)

  // ── @m1.1 登录：请求经主进程转发，会话 cookie 留在主进程 ──
  await page.locator('input[type=email]').fill(stub.credentials.email)
  await page.locator('input[type=password]').fill(stub.credentials.password)
  await page.locator('button[type=submit]').click()
  await page.waitForURL(/#\/home/)
  assert.equal(await page.evaluate(() => document.cookie), '', 'the session cookie must not be readable by the page')

  // ── @m1.1 P-7.1 Home：最近添加与存储用量 ──
  const recent = page.getByRole('region', { name: 'Recently added' })
  await recent.getByText('Harbor at dawn').waitFor()
  await recent.getByText('Studio notes cover').waitFor()
  assert.equal(await page.getByTestId('home-storage-total').textContent(), '4.0 MB')
  await until(() => page.evaluate(() => [...document.images].some(image => image.naturalWidth > 0)))
  await page.screenshot({ path: path.join(reports, 'home.png') })

  // ── @m1.1 P-2.1 上传：分片直传存储（跨源），完成后出现在 Home ──
  const title = `desktop-upload-${Date.now()}`
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: `${title}.png`,
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64'
      )
    })
  await recent.getByText(title).waitFor()
  assert(stub.state.requests.some(request => request.startsWith('PUT /storage/upload/')))

  // ── @m1.1 P-3.1 Library：列表与缩略图；重新加载后仍是登录状态 ──
  await page.getByRole('link', { name: 'Library' }).click()
  await page.waitForURL(/#\/library/)
  await page.locator('[data-total="3"]').waitFor()
  await page.getByRole('button', { name: 'Open Harbor at dawn' }).waitFor()
  await page.reload()
  await page.waitForURL(/#\/library/)
  await page.getByRole('button', { name: `Open ${title}` }).waitFor()
  await page.screenshot({ path: path.join(reports, 'library.png') })
  assert.deepEqual(stub.state.violations, [])

  // ── 服务端连不上：外壳仍可用 ──
  stub.state.offline = true
  await page.reload()
  await page.getByTestId('updates-open').click()
  await page.getByTestId('updates-status').waitFor()
  console.log('Desktop UI, preload, window IPC, sign-in, Home, upload and Library passed')
} catch (error) {
  for (const [i, page] of (app?.windows() ?? []).entries())
    await page.screenshot({ path: path.join(reports, `failure-${i}.png`) }).catch(() => undefined)
  console.error('Stub API requests:', stub.state.requests.join(', '))
  console.error('Stub API violations:', stub.state.violations.join('; ') || 'none')
  throw error
} finally {
  try {
    await app?.close()
  } finally {
    await stub.close()
    await rm(userData, { recursive: true, force: true })
  }
}
