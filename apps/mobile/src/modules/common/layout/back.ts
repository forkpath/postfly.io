import { router } from 'expo-router'

/**
 * 推入页面的返回键：回到打开它的那一页。页面是直接打开的（推送、链接）而没有上一页时，
 * 回到 `fallback`，这样返回键永远有去处（D-068）。
 */
export const backOr = (fallback: string) => () => {
  if (router.canGoBack()) {
    router.back()
    return
  }
  router.replace(fallback)
}
