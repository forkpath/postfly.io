import { createFileRoute, redirect } from '@tanstack/react-router'

import { pathsConfig } from '@libs/studio'

// 桌面端没有营销首页：直接进入产品首页，未登录时由 `_app` 布局转到登录页。
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({ to: pathsConfig.app.home })
  }
})
