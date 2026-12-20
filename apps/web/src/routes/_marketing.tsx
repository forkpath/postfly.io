import { useEffect, useState } from 'react'
import { createFileRoute, Outlet } from '@tanstack/react-router'

import { Footer } from '~/components/marketing/layout/footer'
import { Navbar } from '~/components/marketing/layout/navbar'

/* 营销站点无路径布局路由（Navbar + Outlet + Footer），底色为设计系统的「墙纸」 */
export const Route = createFileRoute('/_marketing')({
  component: MarketingLayout
})

function MarketingLayout() {
  // 页面先由服务端渲染；客户端接管后打上标记，端到端测试据此判断按钮已可交互。
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    setHydrated(true)
  }, [])

  return (
    <div
      data-hydrated={hydrated ? 'true' : undefined}
      data-testid="marketing-layout"
      className="wallpaper flex min-h-screen w-full flex-col self-stretch overflow-x-clip"
    >
      <Navbar />
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>
      <Footer />
    </div>
  )
}
