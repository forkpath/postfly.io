import { Redirect, Stack } from 'expo-router'

import { pathsConfig } from '~/config/paths'
import { authClient } from '~/lib/auth'
import { Spinner } from '~/modules/common/spinner'
import { ProductProvider } from '~/modules/product/product-provider'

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
