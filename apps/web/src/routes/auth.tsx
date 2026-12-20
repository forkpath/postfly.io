import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { DESKTOP_SIGN_IN_PATH, DEVICE_APPROVAL_PREFIX } from '@libs/auth-contract'
import { useTranslation } from '@libs/i18n'
import { authClient, GoLink, pathsConfig } from '@libs/studio'
import { Icons } from '@libs/ui-web'

export const Route = createFileRoute('/auth')({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // authClient.getSession() 运行时返回: null | { session, user }
    // TypeScript 类型与运行时不一致，需要类型断言
    const session = (await authClient.getSession()) as unknown as {
      session: unknown
      user: { id: string } | null
    } | null
    // 插件登录的确认页要求已登录：已登录就留在这页，未登录先去登录，登录后回到这页。
    if (location.pathname.startsWith(DEVICE_APPROVAL_PREFIX)) {
      if (session?.user) return
      throw redirect({
        to: pathsConfig.auth.login,
        search: { redirectTo: location.pathname, invitationId: undefined, email: undefined }
      })
    }

    // 桌面端经浏览器登录的页面：已登录时确认账号，未登录时由页面自己带去登录。
    if (location.pathname === DESKTOP_SIGN_IN_PATH) return

    if (session?.user) {
      // 已登录用户直接进入产品首页
      throw redirect({ to: pathsConfig.app.home })
    }

    // 未登录用户访问 /auth 时重定向到 /auth/login
    if (location.pathname === '/auth') {
      throw redirect({
        to: pathsConfig.auth.login,
        search: { redirectTo: undefined, invitationId: undefined, email: undefined }
      })
    }
  },
  component: AuthLayout
})

function AuthLayout() {
  const { t } = useTranslation('common')

  return (
    <main className="grid h-full w-full flex-1 lg:grid-cols-2">
      <section className="flex h-full flex-col items-center justify-center p-6 lg:p-10">
        <header className="text-navy -mt-1 mb-auto flex self-start justify-self-start">
          <GoLink href={pathsConfig.index} className="flex shrink-0 items-center gap-3" aria-label={t('home')}>
            <Icons.Logo className="text-primary h-8" />
            <Icons.LogoText className="text-foreground h-4" />
          </GoLink>
        </header>
        <div className="mt-16 mb-auto flex w-full max-w-md flex-col gap-6 pb-16">
          <Outlet />
        </div>
      </section>

      <aside className="bg-muted hidden flex-1 lg:block"></aside>
    </main>
  )
}
