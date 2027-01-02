import './instrument'

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { app, BrowserWindow, ipcMain, net, protocol, session, shell } from 'electron'

import { DESKTOP_CALLBACK_SCHEME } from '@libs/auth-contract/desktop'

import { registerAllHandlers } from '~/main/handlers/index'
import { browserSignInChannels } from '~/shared/browser-sign-in'

import { resolveApiEndpoint } from './api-endpoint'
import { APP_ENTRY, APP_ORIGIN, APP_SCHEME, createAppProtocolHandler, decideNavigation } from './app-protocol'
import { callbackLinkFromArgv, createBrowserSignIn } from './browser-sign-in'
import { COLLAB_ENDPOINT_CHANNEL, collabEndpointOf } from './collab-endpoint'
import { registerSmokeReport } from './smoke'
import { isTrustedUpdateSender, registerUpdateHandlers } from './updates/ipc'
import { createUpdateService } from './updates/runtime'
import { installWebOriginBridge } from './web-origin'

let updates: ReturnType<typeof createUpdateService>

let mainWindow: BrowserWindow | null = null
let browserSignIn: ReturnType<typeof createBrowserSignIn> | null = null

// 浏览器里完成的登录经 `postfly://auth/callback` 交回应用。系统把链接交给已经在运行的那个
// 实例：macOS 走 `open-url`；Windows / Linux 会再启动一个实例并把链接放在启动参数里，
// 这个实例拿不到锁就退出，链接由 `second-instance` 交给先启动的实例。
const isFirstInstance = app.requestSingleInstanceLock()
if (!isFirstInstance) app.quit()

function registerCallbackScheme() {
  // 开发时应用由 electron 可执行文件加脚本路径启动，要把脚本路径一起登记。
  if (process.defaultApp && process.argv[1])
    app.setAsDefaultProtocolClient(DESKTOP_CALLBACK_SCHEME, process.execPath, [path.resolve(process.argv[1])])
  else app.setAsDefaultProtocolClient(DESKTOP_CALLBACK_SCHEME)
}

function showMainWindow() {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

/** 系统交来一个链接：是本应用刚发起的登录回跳就换会话，并把结果告诉界面。 */
async function receiveLink(link: string | undefined) {
  if (!link || !browserSignIn) return
  const outcome = await browserSignIn.handleLink(link)
  if (!outcome) return
  showMainWindow()
  if (mainWindow && !mainWindow.webContents.isDestroyed())
    mainWindow.webContents.send(browserSignInChannels.finished, outcome)
}

app.on('second-instance', (_event, argv) => {
  showMainWindow()
  void receiveLink(callbackLinkFromArgv(argv))
})
app.on('open-url', (event, url) => {
  event.preventDefault()
  void receiveLink(url)
})

// 必须在 app ready 之前声明：标准、安全的协议才有 origin、本地存储和 fetch。
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

/**
 * An installed app takes its icon from the package. A build run straight from the repository has none,
 * so macOS shows Electron's in the Dock and Windows / Linux show it on the window: use the product's.
 */
const DEV_ICON = path.join(__dirname, '../../build-resources/icon.png')
const devIcon = () => (!app.isPackaged && existsSync(DEV_ICON) ? DEV_ICON : undefined)

const createWindow = () => {
  const icon = devIcon()
  if (icon && process.platform === 'darwin') app.dock?.setIcon(icon)

  mainWindow = new BrowserWindow({
    ...(icon && process.platform !== 'darwin' && { icon }),
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'darwin' && {
      titleBarStyle: 'hidden',
      // On the page header's centre line (42px down), left of the sidebar switch at x=96 (D-072).
      trafficLightPosition: { x: 26, y: 35 }
    }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    updates.start()
  })

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  registerAllHandlers(mainWindow)
  registerSmokeReport(mainWindow)

  const devUrl = !app.isPackaged ? process.env.DESKTOP_DEV_URL : undefined
  const trustedUrl = devUrl || APP_ENTRY
  registerUpdateHandlers(mainWindow, updates.service, trustedUrl)
  const window = mainWindow
  ipcMain.removeHandler(browserSignInChannels.start)
  ipcMain.handle(browserSignInChannels.start, (event, provider: unknown) => {
    if (!isTrustedUpdateSender(event, window, trustedUrl)) throw new Error('Invalid sign-in request')
    return browserSignIn?.start(provider) ?? false
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const decision = decideNavigation(url, trustedUrl)
    if (decision.kind === 'allow') return
    event.preventDefault()
    if (decision.kind === 'redirect') void mainWindow?.loadURL(decision.url)
  })
  // Use the same encoding for loading and trust checks (for example Windows ~ paths).
  void mainWindow.loadURL(trustedUrl)

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  if (!isFirstInstance) return
  registerCallbackScheme()
  updates = createUpdateService()
  const metadata = JSON.parse(readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')) as {
    desktopTestApiEndpoint?: unknown
  }
  const apiEndpoint = resolveApiEndpoint(process.env.VITE_API_ENDPOINT as string, metadata)
  installWebOriginBridge(session.defaultSession, APP_ORIGIN, new URL(apiEndpoint).origin)
  ipcMain.handle(COLLAB_ENDPOINT_CHANNEL, () => collabEndpointOf(apiEndpoint))
  browserSignIn = createBrowserSignIn({
    origin: apiEndpoint,
    fetch: (input, init) => net.fetch(input, init),
    openExternal: url => shell.openExternal(url)
  })
  protocol.handle(
    APP_SCHEME,
    createAppProtocolHandler({
      apiEndpoint,
      rendererRoot: path.join(__dirname, '../renderer'),
      fetch: (input, init) => net.fetch(input, init)
    })
  )
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => updates?.dispose())
