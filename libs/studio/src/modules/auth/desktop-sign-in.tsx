import type { DesktopSignInRequest } from '@libs/auth-contract'

import { useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { DESKTOP_CLIENT_ID, desktopCallbackUrl, desktopSignInPath } from '@libs/auth-contract'
import { useTranslation } from '@libs/i18n'
import { Button } from '@libs/ui-web'

import { pathsConfig } from '../../config/paths'
import { authClient } from '../../lib/auth/client'
import { AuthHeader } from './layout/header'
import { requestDesktopCode } from './lib/desktop'

interface DesktopSignInPageProps {
  /** The attempt the desktop app put in the address; null when it is missing or malformed. */
  readonly request: DesktopSignInRequest | null
  /** Follows the link that hands the code to the desktop app. */
  readonly open?: (link: string) => void
}

const followLink = (link: string) => window.location.assign(link)

/**
 * Where the system browser signs the desktop app in. The desktop app opens this page with the
 * public half of a secret it keeps; the person signs in here like on the web (Google and GitHub
 * included), confirms the account, and the page hands the app a one-time code that only the app
 * holding the secret can turn into a session of its own.
 */
export const DesktopSignInPage = ({ request, open = followLink }: DesktopSignInPageProps) => {
  const { t } = useTranslation('auth')
  const session = authClient.useSession() as unknown as {
    data?: { user?: { email?: string } } | null
    isPending?: boolean
  }
  const email = session.data?.user?.email
  const signedOut = !session.isPending && !session.data?.user
  const provider = request?.provider

  const [providerFailed, setProviderFailed] = useState(false)
  const started = useRef(false)
  useEffect(() => {
    if (!request || !provider || !signedOut || started.current) return
    started.current = true
    // Back on this page the person is signed in, so the provider is not named again.
    const back = desktopSignInPath({ state: request.state, codeChallenge: request.codeChallenge })
    authClient.signIn
      .social({ provider, callbackURL: back, errorCallbackURL: pathsConfig.auth.error })
      .then(result => {
        if ((result as { error?: unknown } | undefined)?.error) setProviderFailed(true)
      })
      .catch(() => setProviderFailed(true))
  }, [request, provider, signedOut])

  const hand = useMutation<string, Error, DesktopSignInRequest>({
    mutationFn: async attempt => {
      const code = await requestDesktopCode(DESKTOP_CLIENT_ID, attempt)
      return desktopCallbackUrl(code, attempt.state)
    },
    onSuccess: link => open(link)
  })

  if (!request) {
    return (
      <div data-testid="desktop-invalid">
        <AuthHeader title={t('desktop.invalid.title')} description={t('desktop.invalid.description')} />
      </div>
    )
  }
  if (hand.data) {
    return (
      <div data-testid="desktop-handed" className="flex flex-col gap-6">
        <AuthHeader title={t('desktop.handed.title')} description={t('desktop.handed.description')} />
        <Button asChild variant="outline" className="self-start">
          <a data-testid="desktop-open-again" href={hand.data}>
            {t('desktop.handed.retry')}
          </a>
        </Button>
      </div>
    )
  }
  if (session.isPending) {
    return (
      <p role="status" className="text-muted-foreground text-sm">
        {t('desktop.checking')}
      </p>
    )
  }
  if (signedOut) {
    const back = desktopSignInPath({ state: request.state, codeChallenge: request.codeChallenge })
    return (
      <div data-testid="desktop-signed-out" className="flex flex-col gap-6">
        <AuthHeader title={t('desktop.title')} description={t('desktop.description')} />
        {provider && !providerFailed ? (
          <p role="status" className="text-muted-foreground text-sm capitalize">
            {t('desktop.redirecting', { provider })}
          </p>
        ) : (
          <>
            {providerFailed && (
              <p role="alert" className="text-destructive text-sm">
                {t('desktop.failed')}
              </p>
            )}
            <p className="text-muted-foreground text-sm">{t('desktop.signInFirst')}</p>
            <Button asChild className="self-start">
              <a
                data-testid="desktop-sign-in-first"
                href={`${pathsConfig.auth.login}?${new URLSearchParams({ redirectTo: back }).toString()}`}
              >
                {t('desktop.signIn')}
              </a>
            </Button>
          </>
        )}
      </div>
    )
  }

  return (
    <div data-testid="desktop-confirm" className="flex flex-col gap-6">
      <AuthHeader title={t('desktop.title')} description={t('desktop.description')} />
      {email && <p className="text-sm">{t('desktop.account', { email })}</p>}
      <p className="text-muted-foreground text-sm">{t('desktop.warning')}</p>
      {hand.isError && (
        <p role="alert" className="text-destructive text-sm">
          {t('desktop.failed')}
        </p>
      )}
      <Button
        data-testid="desktop-continue"
        className="self-start"
        disabled={hand.isPending}
        onClick={() => hand.mutate(request)}
      >
        {t('desktop.continue')}
      </Button>
    </div>
  )
}
