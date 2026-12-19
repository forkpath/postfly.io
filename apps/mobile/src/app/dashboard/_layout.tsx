import { useCallback } from 'react'

import { Redirect, router, Stack, usePathname } from 'expo-router'

import { pathsConfig } from '~/config/paths'
import { authClient } from '~/lib/auth'
import { Spinner } from '~/modules/common/spinner'
import { ProductProvider } from '~/modules/product/product-provider'
import { usePush } from '~/modules/product/use-push'
import { usePendingShare } from '~/modules/product/use-share-intake'

/** 登录后还有没处理的分享时，带用户去保存页。 */
function PendingShare() {
  const pathname = usePathname()
  usePendingShare(
    pathname,
    useCallback(() => router.push(pathsConfig.dashboard.user.share), [])
  )
  return null
}

/** 登记这台手机接收推送，并在用户点开推送时带去对应的页面。 */
function Push() {
  usePush(useCallback((path: string) => router.push(path as never), []))
  return null
}

export default function DashboardLayout() {
  const session = authClient.useSession()

  if (session.isPending) {
    return <Spinner modal={false} />
  }

  if (!session.data) {
    return <Redirect href={pathsConfig.index} />
  }

  // 登录后的所有页面都在「当前工作区」里：标签页，以及从标签页推入的页面（如资产详情）。
  // 上传队列也挂在这里，切换页面时上传不会中断。
  return (
    <ProductProvider>
      <PendingShare />
      <Push />
      <Stack
        screenOptions={{
          animation: 'fade',
          animationDuration: 200,
          headerShown: false
        }}
      />
    </ProductProvider>
  )
}
