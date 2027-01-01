import type { User } from '@libs/auth-contract'

import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { ApiClientProvider } from '@libs/api-client'
import { authClient, CollabEndpointProvider, pathsConfig, ProductShell } from '@libs/studio'

import { DesktopVersion } from '~/renderer/components/desktop-version'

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
    // Pages come from app://postfly, so the editor asks the main process where the server's socket is.
    const collabEndpoint = (await window.electronAPI?.collabEndpoint?.()) ?? null
    return { user: session.user, collabEndpoint }
  },
  component: AppLayout
})

function AppLayout() {
  const { user, collabEndpoint } = Route.useRouteContext()
  const { data: session } = authClient.useSession()
  return (
    <ApiClientProvider options={{ baseURL: apiBaseURL, runtime: 'desktop' }}>
      <CollabEndpointProvider value={collabEndpoint}>
        <ProductShell
          user={(session?.user ?? user) as User}
          platform="desktop"
          aboutVersion={<DesktopVersion />}
          windowControls={window.electronAPI?.platform === 'darwin' ? 'macos' : undefined}
        >
          <Outlet />
        </ProductShell>
      </CollabEndpointProvider>
    </ApiClientProvider>
  )
}
