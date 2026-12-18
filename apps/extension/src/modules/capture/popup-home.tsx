import type { PendingSignIn, SignInProblem } from '~/lib/auth/device-sign-in'

import { useEffect } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Button, buttonVariants, Icons, Skeleton } from '@libs/ui-web'

import { appConfig } from '~/config/app'
import { authClient, refreshSession } from '~/lib/auth'
import { clearAuthToken } from '~/lib/auth/token'
import { Message, sendMessage } from '~/lib/messaging'
import { StorageKey, useStorage } from '~/lib/storage'

export type PopupStatus = 'loading' | 'signedOut' | 'approving' | 'signedIn'

interface PopupContentProps {
  readonly status: PopupStatus
  /** Web 端的站点地址，Library 在那里打开。 */
  readonly webUrl: string
  /** 等待在网页上批准的登录；只在 `approving` 时需要。 */
  readonly pending?: PendingSignIn | null
  /** 上一次登录没成功的原因。 */
  readonly problem?: SignInProblem | null
  /** 正在向服务端要登录代码。 */
  readonly starting?: boolean
  readonly onSignIn?: () => void
  readonly onCancel?: () => void
}

/**
 * 弹窗主体：未登录时点「登录」，插件拿到一个代码并打开网页确认页；批准后插件得到自己的会话。
 * 登录后显示「最近收集」，目前只有空状态。
 */
export const PopupContent = ({
  status,
  webUrl,
  pending,
  problem,
  starting = false,
  onSignIn,
  onCancel
}: PopupContentProps) => {
  const { t } = useTranslation('product')

  if (status === 'loading') {
    return (
      <main className="flex w-full flex-col gap-3" aria-busy="true" data-testid="popup-loading">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-28 w-full rounded-2xl" />
      </main>
    )
  }

  if (status === 'approving' && pending) {
    return (
      <main className="flex w-full flex-col items-center gap-3 text-center" data-testid="popup-approving">
        <h1 className="text-base font-medium">{t('extension.approving.title')}</h1>
        <p className="text-muted-foreground text-sm text-pretty">{t('extension.approving.description')}</p>
        <div className="border-border w-full rounded-2xl border px-4 py-3">
          <p className="text-muted-foreground text-xs">{t('extension.approving.code')}</p>
          <p className="mt-1 font-mono text-2xl tracking-widest" data-testid="popup-user-code">
            {pending.userCode}
          </p>
        </div>
        <a
          href={pending.approvalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants(), 'w-full')}
          data-testid="popup-open-approval"
        >
          {t('extension.approving.open')}
        </a>
        <Button variant="ghost" className="w-full" onClick={onCancel} data-testid="popup-cancel-sign-in">
          {t('extension.approving.cancel')}
        </Button>
      </main>
    )
  }

  if (status !== 'signedIn') {
    return (
      <main className="flex w-full flex-col items-center gap-3 text-center" data-testid="popup-signed-out">
        <Icons.Logo className="text-primary w-14" />
        <h1 className="text-base font-medium">{t('extension.signedOut.title')}</h1>
        <p className="text-muted-foreground text-sm text-pretty">{t('extension.signedOut.description')}</p>
        {problem && (
          <p role="alert" className="text-destructive text-sm text-pretty" data-testid="popup-sign-in-problem">
            {t(`extension.signedOut.problem.${problem}`)}
          </p>
        )}
        <Button className="mt-1 w-full" disabled={starting} onClick={onSignIn} data-testid="popup-sign-in">
          {t('extension.signedOut.cta')}
        </Button>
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

interface SessionView {
  readonly isPending: boolean
  readonly hasUser: boolean
  readonly failed: boolean
}

interface PopupState {
  readonly ready: boolean
  readonly token: string | null
  readonly pending: PendingSignIn | null
  readonly session: SessionView
}

/** Which of the popup's views the stored sign-in state and the server's answer add up to. */
export function popupStatusOf({ ready, token, pending, session }: PopupState): PopupStatus {
  if (!ready) return 'loading'
  if (!token) return pending ? 'approving' : 'signedOut'
  if (session.hasUser) return 'signedIn'
  if (session.isPending) return 'loading'
  // No answer from the server is not a refusal: stay signed in rather than throw the session away.
  return session.failed ? 'signedIn' : 'signedOut'
}

/** True when the server answered and no longer knows the stored token, so it should be forgotten. */
export function tokenWasRevoked({ ready, token, session }: PopupState): boolean {
  return ready && !!token && !session.isPending && !session.failed && !session.hasUser
}

/**
 * 插件有自己的会话，不跟随 Web 的 cookie：状态存在插件存储里，登录的等待由 background 完成，
 * 所以确认页把弹窗挤掉、再打开弹窗时，这里接着显示当时的状态。
 */
export const PopupHome = () => {
  const token = useStorage(StorageKey.AUTH_TOKEN)
  const pending = useStorage(StorageKey.SIGN_IN)
  const problem = useStorage(StorageKey.SIGN_IN_PROBLEM)
  // Asked per token, so an answer given before the token arrived is never read as "revoked".
  const session = useQuery({
    queryKey: ['auth', 'extension-session', token.data],
    queryFn: async () => (await authClient.getSession()) as unknown as { user?: { id: string } | null } | null,
    enabled: token.ready && !!token.data,
    retry: false
  })

  const start = useMutation({ mutationFn: () => sendMessage(Message.SIGN_IN_START) })
  const cancel = useMutation({ mutationFn: () => sendMessage(Message.SIGN_IN_CANCEL) })

  const state: PopupState = {
    ready: token.ready && pending.ready,
    token: token.data,
    pending: pending.data,
    session: { isPending: session.isPending, hasUser: !!session.data?.user, failed: session.isError }
  }

  // The header's session reader knows nothing about the token: ask again whenever it appears or goes away.
  const tokenValue = token.ready ? token.data : undefined
  useEffect(() => {
    if (tokenValue !== undefined) refreshSession()
  }, [tokenValue])

  const hasPending = pending.ready && !!pending.data
  useEffect(() => {
    if (hasPending) void sendMessage(Message.SIGN_IN_RESUME)
  }, [hasPending])

  const revoked = tokenWasRevoked(state)
  useEffect(() => {
    if (revoked) void clearAuthToken()
  }, [revoked])

  return (
    <PopupContent
      status={popupStatusOf(state)}
      webUrl={appConfig.url}
      pending={pending.data}
      problem={problem.data}
      starting={start.isPending}
      onSignIn={() => start.mutate()}
      onCancel={() => cancel.mutate()}
    />
  )
}
