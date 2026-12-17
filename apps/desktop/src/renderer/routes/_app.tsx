import type { User } from '@libs/auth-contract'

import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { ApiClientProvider } from '@libs/api-client'
import { authClient, pathsConfig, ProductShell } from '@libs/studio'

const apiBaseURL = `${(import.meta.env.VITE_API_ENDPOINT as string | undefined) ?? ''}/api/v1`

// 产品页面共享布局（pathless route）：需要登录，外壳与 Web 共用。
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    // authClient.getSession() 运行时返回: null | { session, user }
    const session = (await authClient.getSession()) as unknown as { session: unknown; user: User | null } | null
    if (!session?.user) {
      throw redirect({
        to: pathsConfig.auth.login,
        search: { redirectTo: location.pathname, invitationId: undefined, email: undefined }
      })
    }
    return { user: session.user }
  },
  component: AppLayout
})

function AppLayout() {
  const { user } = Route.useRouteContext()
  const { data: session } = authClient.useSession()
  return (
    <ApiClientProvider options={{ baseURL: apiBaseURL, runtime: 'desktop' }}>
      {/* 账号设置与管理后台只在 Web 提供。 */}
      <ProductShell user={(session?.user ?? user) as User} accountLinks={false}>
        <Outlet />
      </ProductShell>
    </ApiClientProvider>
  )
}
