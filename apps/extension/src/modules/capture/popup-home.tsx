import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { buttonVariants, Icons, Skeleton } from '@libs/ui-web'

import { appConfig } from '~/config/app'
import { authClient } from '~/lib/auth'

export type PopupStatus = 'loading' | 'signedOut' | 'signedIn'

interface PopupContentProps {
  readonly status: PopupStatus
  /** Web 端的站点地址，登录页和 Library 都在那里打开。 */
  readonly webUrl: string
}

/** 弹窗主体：未登录时引导去 Web 登录；登录后显示「最近收集」，目前只有空状态。 */
export const PopupContent = ({ status, webUrl }: PopupContentProps) => {
  const { t } = useTranslation('product')

  if (status === 'loading') {
    return (
      <main className="flex w-full flex-col gap-3" aria-busy="true" data-testid="popup-loading">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-28 w-full rounded-2xl" />
      </main>
    )
  }

  if (status === 'signedOut') {
    return (
      <main className="flex w-full flex-col items-center gap-3 text-center" data-testid="popup-signed-out">
        <Icons.Logo className="text-primary w-14" />
        <h1 className="text-base font-medium">{t('extension.signedOut.title')}</h1>
        <p className="text-muted-foreground text-sm text-pretty">{t('extension.signedOut.description')}</p>
        <a
          href={`${webUrl}/auth/login`}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants(), 'mt-1 w-full')}
          data-testid="popup-sign-in"
        >
          {t('extension.signedOut.cta')}
        </a>
      </main>
    )
  }

  return (
    <main className="flex w-full flex-col gap-3" data-testid="popup-signed-in">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-base font-medium">{t('extension.recent.title')}</h1>
        <a
          href={`${webUrl}/library`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary text-sm underline-offset-4 hover:underline"
          data-testid="popup-open-library"
        >
          {t('extension.openLibrary')}
        </a>
      </div>
      <div
        className="border-border flex flex-col items-center gap-2 rounded-2xl border border-dashed px-4 py-8 text-center"
        data-testid="popup-recent-empty"
      >
        <Icons.LayoutGrid className="text-muted-foreground size-6" />
        <p className="text-sm font-medium">{t('extension.recent.emptyTitle')}</p>
        <p className="text-muted-foreground text-sm text-pretty">{t('extension.recent.emptyDescription')}</p>
      </div>
    </main>
  )
}

/** 登录态与 Web 共用同一个会话 cookie，所以在 Web 登录或退出后，这里随之变化。 */
export const PopupHome = () => {
  const session = authClient.useSession()
  const status: PopupStatus = session.isPending ? 'loading' : session.data?.user ? 'signedIn' : 'signedOut'

  return <PopupContent status={status} webUrl={appConfig.url} />
}
