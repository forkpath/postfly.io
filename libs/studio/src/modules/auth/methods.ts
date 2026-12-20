import type { SocialProvider } from '@libs/auth-contract'

/**
 * 登录页可以提供哪些登录方式。邮箱密码始终可用；下面三种都要离开当前窗口才能完成：
 * - social：跳到 Google / GitHub 授权后再跳回来；
 * - passkey：浏览器的通行密钥只在 http(s) 站点上可用；
 * - magicLink：邮件里的链接会在浏览器里完成登录，而不是在发起登录的窗口里。
 *
 * 桌面端的窗口只停留在应用自己的界面上（见 apps/desktop/src/main/app-protocol.ts），
 * 所以桌面端的登录页不提供通行密钥和邮件链接；Google / GitHub 交给系统浏览器完成
 * （`browser`，见 apps/desktop/src/main/browser-sign-in.ts），避免出现点了没有反应的入口。
 */
export interface SignInMethods {
  readonly social: boolean
  readonly passkey: boolean
  readonly magicLink: boolean
  /** 给出时，Google / GitHub 不在当前窗口里跳转，而是交给系统浏览器完成。 */
  readonly browser?: BrowserSignIn
}

/** 把第三方登录交给系统浏览器的入口（桌面端由主进程提供）。 */
export interface BrowserSignIn {
  /** 用系统浏览器打开登录页；打不开时返回 false。 */
  start(provider: SocialProvider): Promise<boolean>
  /** 浏览器把登录交回应用（或失败）时回调；返回取消订阅的函数。 */
  onFinished(callback: (outcome: 'signed-in' | 'failed') => void): () => void
}

/** Web：全部登录方式。 */
export const ALL_SIGN_IN_METHODS: SignInMethods = { social: true, passkey: true, magicLink: true }

/** 桌面端：只提供能在应用窗口内完成的登录方式。 */
export const IN_WINDOW_SIGN_IN_METHODS: SignInMethods = { social: false, passkey: false, magicLink: false }
