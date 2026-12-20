import type { SignInMethods } from '@libs/studio'

/**
 * 桌面端的登录方式：邮箱密码在窗口内完成；Google / GitHub 交给系统浏览器，完成后经
 * `postfly://auth/callback` 回到应用（见 src/main/browser-sign-in.ts）。
 * 通行密钥和邮件链接仍然不提供。
 */
export const DESKTOP_SIGN_IN_METHODS: SignInMethods = {
  social: true,
  passkey: false,
  magicLink: false,
  browser: {
    start: provider => window.electronAPI.browserSignIn.start(provider),
    onFinished: callback => window.electronAPI.browserSignIn.onFinished(callback)
  }
}
