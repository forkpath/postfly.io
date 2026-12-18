import './instrument'

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { app, BrowserWindow, ipcMain, net, protocol, session } from 'electron'

import { registerAllHandlers } from '~/main/handlers/index'

import { resolveApiEndpoint } from './api-endpoint'
import { APP_ENTRY, APP_ORIGIN, APP_SCHEME, createAppProtocolHandler, decideNavigation } from './app-protocol'
import { COLLAB_ENDPOINT_CHANNEL, collabEndpointOf } from './collab-endpoint'
import { registerSmokeReport } from './smoke'
import { registerUpdateHandlers } from './updates/ipc'
import { createUpdateService } from './updates/runtime'
import { installWebOriginBridge } from './web-origin'

let updates: ReturnType<typeof createUpdateService>

let mainWindow: BrowserWindow | null = null

// 必须在 app ready 之前声明：标准、安全的协议才有 origin、本地存储和 fetch。
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'darwin' && {
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 16, y: 16 }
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
  updates = createUpdateService()
  const metadata = JSON.parse(readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')) as {
    desktopTestApiEndpoint?: unknown
  }
  const apiEndpoint = resolveApiEndpoint(process.env.VITE_API_ENDPOINT as string, metadata)
  installWebOriginBridge(session.defaultSession, APP_ORIGIN, new URL(apiEndpoint).origin)
  ipcMain.handle(COLLAB_ENDPOINT_CHANNEL, () => collabEndpointOf(apiEndpoint))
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
