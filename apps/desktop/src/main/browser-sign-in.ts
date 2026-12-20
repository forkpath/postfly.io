import { createHash, randomBytes } from 'node:crypto'
import type { BrowserSignInOutcome } from '~/shared/browser-sign-in'

import { desktopSignInPath, parseDesktopCallbackUrl } from '@libs/auth-contract/desktop'
import { SocialProvider } from '@libs/common'

/**
 * Google / GitHub 登录要在浏览器里完成，而应用窗口只停留在自己的界面上。所以这类登录交给
 * 系统浏览器：
 * 1. 主进程生成一个只留在自己内存里的密钥（verifier），把它的 SHA-256（challenge）和本次
 *    尝试的标识（state）带在网页地址上，用系统浏览器打开 Web 的桌面端登录页；
 * 2. 人在网页上登录并确认后，网页拿到一个一次性代码，经 `postfly://auth/callback` 交回应用；
 * 3. 主进程用代码 + state + verifier 向服务端换会话。会话 cookie 进主进程的 cookie 存储，
 *    和窗口内邮箱密码登录得到的会话在同一个地方，界面读不到。
 * 链接被别的程序截走也换不到会话：它没有 verifier。
 */
export interface BrowserSignInDeps {
  /** Web 站点与服务端的地址（同一个 origin）。 */
  readonly origin: string
  /** Electron 的 `net.fetch`：响应里的会话 cookie 进主进程的 cookie 存储。 */
  readonly fetch: (input: string, init: RequestInit) => Promise<Response>
  readonly openExternal: (url: string) => Promise<void>
  readonly now?: () => number
  readonly random?: (bytes: number) => Buffer
}

export interface BrowserSignIn {
  /** 用系统浏览器打开登录页；打不开时返回 false。 */
  start(provider: unknown): Promise<boolean>
  /** 处理系统交给应用的链接；不是本次登录的回跳时返回 null。 */
  handleLink(link: string): Promise<BrowserSignInOutcome | null>
}

/** 一次尝试的有效期：超过后回跳不再被接受（服务端的代码 5 分钟过期）。 */
export const BROWSER_SIGN_IN_TTL_MS = 10 * 60 * 1000

const TOKEN_PATH = '/api/auth/electron/token'

function isSocialProvider(value: unknown): value is SocialProvider {
  return Object.values(SocialProvider).some(provider => provider === value)
}

/** 只打开 https 的站点；回环地址上的 http 只在开发和测试时出现。 */
export function canOpenInBrowser(origin: string): boolean {
  try {
    const url = new URL(origin)
    if (url.protocol === 'https:') return true
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)
  } catch {
    return false
  }
}

export function createBrowserSignIn(deps: BrowserSignInDeps): BrowserSignIn {
  const now = deps.now ?? Date.now
  const random = deps.random ?? randomBytes
  const origin = new URL(deps.origin).origin
  // 同一时间只有一次尝试：再点一次登录，上一次的回跳就不再被接受。
  let pending: { readonly state: string; readonly verifier: string; readonly expiresAt: number } | null = null

  return {
    async start(provider) {
      if (!canOpenInBrowser(origin)) return false
      const verifier = random(32).toString('base64url')
      const state = random(32).toString('base64url')
      const codeChallenge = createHash('sha256').update(verifier).digest('base64url')
      pending = { state, verifier, expiresAt: now() + BROWSER_SIGN_IN_TTL_MS }
      const path = desktopSignInPath({ state, codeChallenge, ...(isSocialProvider(provider) ? { provider } : {}) })
      try {
        await deps.openExternal(origin + path)
        return true
      } catch {
        pending = null
        return false
      }
    },

    async handleLink(link) {
      const callback = parseDesktopCallbackUrl(link)
      if (!callback) return null
      const attempt = pending
      // 没有在等的尝试、state 对不上或已过期：这个链接不是本应用刚才发起的登录，忽略。
      if (!attempt || attempt.state !== callback.state) return null
      pending = null
      if (now() > attempt.expiresAt) return 'failed'
      try {
        const response = await deps.fetch(origin + TOKEN_PATH, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin },
          body: JSON.stringify({ token: callback.code, state: attempt.state, code_verifier: attempt.verifier }),
          credentials: 'include'
        })
        return response.ok ? 'signed-in' : 'failed'
      } catch {
        return 'failed'
      }
    }
  }
}

/** 从启动参数里找出系统交给应用的回跳链接（Windows / Linux 用启动参数传链接）。 */
export function callbackLinkFromArgv(argv: readonly string[]): string | undefined {
  return argv.find(arg => parseDesktopCallbackUrl(arg) !== null)
}
