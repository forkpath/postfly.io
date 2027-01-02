import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { _electron as electron } from '@playwright/test'
import * as Y from 'yjs'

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
let peer

/** React has rendered something into the page, whichever screen it is. */
const mounted = page => page.waitForFunction(() => Boolean(document.getElementById('app')?.childElementCount))

async function launch() {
  app = await electron.launch({
    ...(unpackaged
      ? { args: ['.', '--no-sandbox', ...testLaunchArgs(userData)] }
      : { executablePath: await executable(outputDirectory()), args: testLaunchArgs(userData) }),
    timeout: 60000
  })
  const window = await app.firstWindow({ timeout: 30000 })
  window.on('pageerror', error => console.error('Renderer error:', error.message))
  window.on('console', message => {
    if (message.type() === 'error') console.error(message.text())
  })
  return window
}

/** 网页交回应用的链接：与 libs/auth-contract 的 `desktopCallbackUrl` 同一格式。 */
function callbackLink(code, state) {
  const token = Buffer.from(JSON.stringify({ identifier: code, state })).toString('base64url')
  return `postfly://auth/callback#token=${token}`
}

/** 像系统那样把链接交给正在运行的应用：macOS 是 open-url，其他系统是第二个实例的启动参数。 */
async function deliverLink(link) {
  await app.evaluate(({ app: electronApp }, url) => {
    if (process.platform === 'darwin') electronApp.emit('open-url', { preventDefault: () => undefined }, url)
    else electronApp.emit('second-instance', {}, [process.execPath, url], process.cwd())
  }, link)
}

async function signIn(window) {
  await window.locator('input[type=email]').fill(stub.credentials.email)
  await window.locator('input[type=password]').fill(stub.credentials.password)
  await window.locator('button[type=submit]').click()
  await window.waitForURL(/#\/home/)
}

/** 另一端的协作者：像 Web 上的编辑器一样，用协作令牌连到同一篇文档。 */
function openPeer(docId) {
  const document = new Y.Doc()
  const socket = new HocuspocusProviderWebsocket({ url: stub.collab.url, WebSocketPolyfill: WebSocket })
  const provider = new HocuspocusProvider({
    websocketProvider: socket,
    name: stub.collab.documentNameOf(docId),
    document,
    token: stub.collab.token
  })
  provider.attach()
  provider.setAwarenessField('user', { id: 'user_web_peer', name: 'Web Peer', color: '#B5532E', image: null })
  const fragment = document.getXmlFragment('default')
  return {
    text: () => fragment.toString(),
    append(text) {
      const paragraph = new Y.XmlElement('paragraph')
      paragraph.insert(0, [new Y.XmlText(text)])
      fragment.insert(fragment.length, [paragraph])
    },
    close() {
      provider.destroy()
      socket.destroy()
    }
  }
}

try {
  if (!unpackaged) packageTest({ DESKTOP_TEST_API_ENDPOINT: stub.base })
  let page = await launch()

  // ── 未登录：外壳、更新面板、preload 与窗口 IPC ──
  await page.reload()
  await mounted(page)
  await page.waitForURL(/#\/auth\/login/)
  assert.match(page.url(), /^app:\/\/postfly\/index\.html#/)
  // 没有待处理的更新时，界面上不放常驻的更新按钮（D-071）。
  assert.equal(await page.getByTestId('updates-open').count(), 0)
  const state = await page.evaluate(() => window.electronAPI.updates.getState())
  assert.equal(state.status, 'unconfigured')
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  await page.evaluate(() => window.electronAPI.maximize())
  await page.waitForFunction(async () => window.electronAPI.isMaximized())
  await page.evaluate(() => window.electronAPI.unmaximize())
  await page.waitForFunction(async () => !(await window.electronAPI.isMaximized()))
  await page.screenshot({ path: path.join(reports, 'updates.png') })
  await page.keyboard.press('Escape')

  // ── @m1.1 登录页：Google / GitHub 交给系统浏览器；没有通行密钥和邮件链接 ──
  await page.reload()
  await page.locator('input[type=password]').waitFor()
  assert.equal(await page.getByRole('button', { name: /passkey/i }).count(), 0, 'unexpected passkey entry')
  assert.equal(await page.getByRole('tab', { name: /magic link/i }).count(), 0)

  // ── @m1.1 经浏览器登录：应用打开网页并带上密钥的公开一半；网页交回的一次性代码换成会话 ──
  // 测试里不真的打开浏览器：记下应用要打开的地址，由测试扮演网页和系统的链接投递。
  await app.evaluate(({ shell }) => {
    globalThis.openedInBrowser = []
    shell.openExternal = async url => {
      globalThis.openedInBrowser.push(url)
    }
  })
  const openedAttempt = async count => {
    const opened = await until(async () => {
      const urls = await app.evaluate(() => globalThis.openedInBrowser)
      return urls.length === count && urls
    })
    const url = new URL(opened[count - 1])
    assert.equal(url.origin + url.pathname, `${stub.base}/auth/desktop`)
    return {
      provider: url.searchParams.get('provider'),
      state: url.searchParams.get('state'),
      codeChallenge: url.searchParams.get('code_challenge')
    }
  }
  const exchanges = () => stub.state.requests.filter(request => request === 'POST /api/auth/electron/token').length

  await page.getByRole('button', { name: /google/i }).click()
  await page.getByTestId('browser-sign-in-waiting').waitFor()
  const first = await openedAttempt(1)
  assert.equal(first.provider, 'google')
  assert.match(first.state, /^[\w-]{43}$/)
  assert.match(first.codeChallenge, /^[\w-]{43}$/)

  // 不是这次登录发起的链接（state 对不上）：应用不理会，也不去问服务端。
  await deliverLink(callbackLink(stub.desktop.approve({ ...first, state: 'x'.repeat(43) }), 'x'.repeat(43)))
  await page.waitForTimeout(500)
  assert.equal(exchanges(), 0)
  await page.getByTestId('browser-sign-in-waiting').waitFor()

  // 服务端不认的代码：登录页提示失败，仍然未登录。
  await deliverLink(callbackLink('0'.repeat(32), first.state))
  await page.getByTestId('browser-sign-in-failed').waitFor()
  assert.equal(exchanges(), 1)
  assert.match(page.url(), /#\/auth\/login/)

  // 重新发起：上一次的回跳作废，新的代码换到会话，窗口进入 Home。
  await page.getByRole('button', { name: /github/i }).click()
  const second = await openedAttempt(2)
  assert.equal(second.provider, 'github')
  assert.notEqual(second.state, first.state)
  await deliverLink(callbackLink(stub.desktop.approve(first), first.state))
  await page.waitForTimeout(500)
  assert.equal(exchanges(), 1, 'a callback for a retired attempt must be ignored')
  const code = stub.desktop.approve(second)
  await deliverLink(callbackLink(code, second.state))
  await page.waitForURL(/#\/home/)
  assert.equal(exchanges(), 2)
  assert.equal(await page.evaluate(() => document.cookie), '', 'the session cookie must not be readable by the page')
  // 同一个链接再来一次：代码和这次尝试都已用掉。
  await deliverLink(callbackLink(code, second.state))
  await page.waitForTimeout(500)
  assert.equal(exchanges(), 2)

  // ── @m1.1 P-7.1 Home：最近添加与存储用量 ──
  const recent = page.getByRole('region', { name: 'Recently added' })
  await recent.getByText('Harbor at dawn').waitFor()
  await recent.getByText('Studio notes cover').waitFor()
  assert.equal(await page.getByTestId('home-storage-total').textContent(), '4.0 MB')
  await until(() => page.evaluate(() => [...document.images].some(image => image.naturalWidth > 0)))
  await page.screenshot({ path: path.join(reports, 'home.png') })

  // ── D-072 应用内不出现标志和产品名。D-073 外壳贴边：侧栏、顶栏之间只有细线；macOS 上侧栏开关在窗口按钮的中线上，
  //    侧栏展开时在侧栏右上角，收成图标栏时紧挨窗口按钮 ──
  const sidebar = page.getByTestId('product-sidebar')
  const toggle = page.getByTestId('sidebar-toggle')
  const header = page.getByTestId('product-header')
  assert.equal(await sidebar.locator('[aria-label="Postfly"]').count(), 0)
  assert.doesNotMatch((await sidebar.textContent()) ?? '', /postfly/i)
  const macChrome = (await toggle.getAttribute('data-beside')) === 'window-buttons'
  assert.equal(
    macChrome,
    process.platform === 'darwin',
    'only a macOS window puts the switch beside the window buttons'
  )
  const box = async locator => {
    const { x, y, width, height } = await locator.boundingBox()
    return { left: x, top: y, right: x + width, bottom: y + height, middle: y + height / 2 }
  }
  if (macChrome) {
    // A small screen (CI runners) opens the window under 1100px wide, where the sidebar starts as a rail.
    const startedAsRail = (await sidebar.getAttribute('data-collapsed')) === 'true'
    if (startedAsRail) {
      await toggle.click()
      await until(async () => (await sidebar.getAttribute('data-collapsed')) === 'false')
    }
    // The width and the switch's place are animated: measure once both have arrived.
    await until(async () => (await box(sidebar)).right === 232 && (await box(toggle)).right === 224)
    const open = {
      toggle: await box(toggle),
      header: await box(header),
      sidebar: await box(sidebar),
      row: await box(page.getByTestId('window-controls-row'))
    }
    // 顶栏高 52，中线 26：窗口按钮从 x=18 起在这条线上，开关也在这条线上。
    assert.equal(open.header.top, 0)
    assert.equal(open.header.bottom, 52)
    assert.equal(open.toggle.middle, 26)
    // 侧栏贴窗口左边和上下边，宽 232；展开时开关在它的右上角。
    assert.deepEqual([open.sidebar.left, open.sidebar.top, open.sidebar.right], [0, 0, 232])
    assert.equal(open.toggle.right, 224)
    assert.equal(open.header.left, 232, "the header starts at the sidebar's hairline")
    assert.ok(open.row.top === 0 && open.row.bottom >= 48, 'the open sidebar keeps its top strip free')
    await toggle.click()
    await until(async () => (await sidebar.getAttribute('data-collapsed')) === 'true')
    await until(async () => (await box(sidebar)).right === 64 && (await box(toggle)).left === 92)
    const rail = { toggle: await box(toggle), header: await box(header), sidebar: await box(sidebar) }
    assert.equal(rail.toggle.middle, 26, "the switch stays on the window buttons' line")
    assert.equal(rail.header.left, 0, 'over the rail the header runs the full width')
    assert.ok(rail.sidebar.top >= rail.header.bottom, 'the rail starts below the header')
    const title = await box(header.getByRole('heading', { level: 1 }))
    assert.ok(title.left >= rail.toggle.right + 8, 'the title clears the window buttons and the switch')
    await page.screenshot({ path: path.join(reports, 'home-rail.png') })
    if (!startedAsRail) {
      await toggle.click()
      await until(async () => (await sidebar.getAttribute('data-collapsed')) === 'false')
    }
  } else {
    assert.equal(await header.locator('[data-testid="sidebar-toggle"]').count(), 1)
    const flush = { header: await box(header), sidebar: await box(sidebar) }
    assert.equal(flush.header.top, 0, 'the header sits flush to the top of the window')
    if ((await sidebar.getAttribute('data-collapsed')) !== null && flush.sidebar.right > 0) {
      assert.deepEqual([flush.sidebar.left, flush.sidebar.top], [0, 0], 'the sidebar sits flush to the window corner')
      assert.equal(flush.header.left, flush.sidebar.right, 'only a hairline separates sidebar and header')
    }
  }

  // ── D-071 检查更新在「设置 → 关于」里：版本号和更新状态都读得到 ──
  await page.getByTestId('account-button').click()
  await page.getByTestId('settings-nav-about').click()
  await page.getByTestId('desktop-version').waitFor()
  await page.getByTestId('desktop-version-status').waitFor()
  await page.getByTestId('desktop-version-check').waitFor()
  await page.screenshot({ path: path.join(reports, 'settings-about.png') })
  await page.keyboard.press('Escape')
  await page.getByTestId('settings-dialog').waitFor({ state: 'hidden' })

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

  // ── D-073 列表是一张表：每行同高、只有细线分隔，标题和日期都不换行 ──
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await page.getByTestId('library-list-header').waitFor()
  const rows = await page
    .getByTestId('library-list')
    .locator('article')
    .evaluateAll(nodes =>
      nodes.map(node => {
        const style = getComputedStyle(node)
        const time = node.querySelector('time')
        return {
          height: node.getBoundingClientRect().height,
          radius: style.borderTopLeftRadius,
          shadow: style.boxShadow,
          timeLines: time
            ? Math.round(time.getBoundingClientRect().height / parseFloat(getComputedStyle(time).lineHeight))
            : 1
        }
      })
    )
  assert.ok(rows.length >= 3)
  for (const row of rows) assert.deepEqual(row, { height: 56, radius: '0px', shadow: 'none', timeLines: 1 })
  await page.screenshot({ path: path.join(reports, 'library-list.png') })
  await page.getByRole('button', { name: 'Grid', exact: true }).click()
  await page.getByTestId('library-grid').waitFor()

  // ── D-074 资产查看器：资产在中间，左右方向键翻页，F 全屏，Esc 先退出全屏再关闭 ──
  await page.getByRole('button', { name: 'Open Harbor at dawn' }).click()
  const viewer = page.getByTestId('asset-detail')
  await viewer.getByRole('heading', { name: 'Harbor at dawn' }).waitFor()
  await viewer.getByTestId('asset-position').waitFor()
  const settled = async () => {
    await viewer.getByTestId('asset-preview').waitFor()
    await until(() => viewer.evaluate(node => getComputedStyle(node).opacity === '1'))
  }
  await settled()
  const stage = await box(viewer.getByTestId('asset-stage'))
  const info = await box(viewer.getByTestId('asset-info'))
  assert.ok(stage.right - stage.left > (info.right - info.left) * 1.5, 'the asset gets most of the window')
  await page.screenshot({ path: path.join(reports, 'viewer.png') })
  await page.keyboard.press('ArrowRight')
  await viewer.getByRole('heading', { name: 'Studio notes cover' }).waitFor()
  await page.keyboard.press('ArrowLeft')
  await viewer.getByRole('heading', { name: 'Harbor at dawn' }).waitFor()
  await page.keyboard.press('f')
  await until(async () => (await viewer.getAttribute('data-fullscreen')) === 'true')
  assert.equal(await viewer.getByTestId('asset-info').count(), 0)
  await settled()
  const full = await box(viewer.getByTestId('asset-stage'))
  const size = await page.evaluate(() => [window.innerWidth, window.innerHeight])
  assert.deepEqual([full.left, full.top, full.right, full.bottom], [0, 0, ...size], 'the asset fills the window')
  await page.screenshot({ path: path.join(reports, 'viewer-fullscreen.png') })
  await page.keyboard.press('Escape')
  await until(async () => (await viewer.getAttribute('data-fullscreen')) === 'false')
  await viewer.getByTestId('asset-info').waitFor()
  await page.keyboard.press('Escape')
  await viewer.waitFor({ state: 'hidden' })

  // ── @m1.2 P-2.4 Studio：新建文档；界面来自 app://postfly，协作连接直连服务端，与另一端实时同步 ──
  await page.getByRole('link', { name: 'Studio' }).click()
  await page.waitForURL(/#\/studio$/)
  await page.getByTestId('studio-new-doc').click()
  await page.waitForURL(/#\/studio\/[^/]+$/)
  const docId = page.url().split('/').pop()
  const saved = '[data-testid=doc-status][data-status=saved]'
  const offline = '[data-testid=doc-status][data-status=offline]'
  await page.locator(saved).waitFor()
  assert.equal(await page.evaluate(() => window.electronAPI.collabEndpoint()), stub.collab.url)
  assert(stub.state.requests.includes('WS /collab'), 'the editor must connect to the collaboration endpoint')

  peer = openPeer(docId)
  await page.getByTestId('doc-editor-content').click()
  await page.keyboard.type('Written on the desktop.')
  await until(() => peer.text().includes('Written on the desktop.'))
  peer.append('Written on the web.')
  await page.getByTestId('doc-editor-content').getByText('Written on the web.').waitFor()
  await page.locator('[data-testid=doc-presence] li[data-user=user_web_peer]').waitFor()
  await page.screenshot({ path: path.join(reports, 'doc.png') })

  // ── @m1.2 协作服务连不上：修改留在本机；重开应用后还在，恢复后与另一端合并 ──
  stub.collab.setDown(true)
  await page.locator(offline).waitFor()
  await page.keyboard.type(' Kept while offline.')
  // 写入本机存储是异步的；等它落盘再关应用。
  await page.waitForTimeout(1000)
  await app.close()
  page = await launch()
  // 会话 cookie 不跨重启保留：重新登录后回到这篇文档。
  // @m1.1 邮箱密码登录：请求经主进程转发，会话 cookie 留在主进程。
  await page.locator('input[type=password]').waitFor()
  await signIn(page)
  assert.equal(await page.evaluate(() => document.cookie), '', 'the session cookie must not be readable by the page')
  await page.evaluate(id => {
    window.location.hash = `#/studio/${id}`
  }, docId)
  await page.locator(offline).waitFor()
  await page.getByTestId('doc-editor-content').getByText('Kept while offline.').waitFor()
  assert(!peer.text().includes('Kept while offline.'))
  stub.collab.setDown(false)
  await until(() => peer.text().includes('Kept while offline.'), 60000)
  await page.locator(saved).waitFor()
  assert.deepEqual(stub.state.violations, [])

  // ── 服务端连不上：外壳仍可用 ──
  stub.state.offline = true
  await page.reload()
  await mounted(page)
  console.log(
    'Desktop UI, preload, window IPC, browser sign-in, sign-in, Home, upload, Library and document editing passed'
  )
} catch (error) {
  for (const [i, page] of (app?.windows() ?? []).entries())
    await page.screenshot({ path: path.join(reports, `failure-${i}.png`) }).catch(() => undefined)
  console.error('Stub API requests:', stub.state.requests.join(', '))
  console.error('Stub API violations:', stub.state.violations.join('; ') || 'none')
  throw error
} finally {
  peer?.close()
  try {
    await app?.close()
  } finally {
    await stub.close()
    await rm(userData, { recursive: true, force: true })
  }
}
