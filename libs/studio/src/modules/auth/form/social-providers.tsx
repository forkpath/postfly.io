import type { BrowserSignIn } from '../methods'
import type { AuthProvider, SocialProvider as SocialProviderType } from '@libs/auth-contract'
import type { Icon } from '@libs/ui-web'

import { memo, useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { useTranslation } from '@libs/i18n'
import { Badge, Button, Icons } from '@libs/ui-web'

import { pathsConfig } from '../../../config/paths'
import { authClient } from '../../../lib/auth/client'
import { auth } from '../lib/api'
import { useAuthFormStore } from './store'

interface SocialProvidersProps {
  readonly providers: SocialProviderType[]
  readonly redirectTo?: string
  /** 给出时，登录交给系统浏览器完成（桌面端），而不是在当前窗口里跳转。 */
  readonly browser?: BrowserSignIn
}

type BrowserState = 'idle' | 'waiting' | 'failed' | 'unavailable'

export const SocialIcons: Record<SocialProviderType, Icon> = {
  github: Icons.Github,
  google: Icons.Google
}

const SocialProvider = ({
  provider,
  isSubmitting,
  onClick,
  actualProvider
}: {
  provider: SocialProviderType
  isSubmitting: boolean
  onClick: () => void
  actualProvider: AuthProvider
}) => {
  const { t } = useTranslation('common')
  const Icon = SocialIcons[provider]

  return (
    <Button
      key={provider}
      variant="outline"
      type="button"
      size="lg"
      className="relative grow basis-28 gap-2"
      disabled={isSubmitting}
      onClick={onClick}
    >
      {isSubmitting && actualProvider === provider ? (
        <Icons.Loader2 className="animate-spin" />
      ) : (
        <>
          <Icon className="size-5 dark:brightness-125" />
          <span className="leading-none capitalize">{provider}</span>
        </>
      )}

      {authClient.isLastUsedLoginMethod(provider) && (
        <Badge className="absolute top-0 -right-4 z-10 -translate-y-1/2 shadow-sm">{t('lastUsed')}</Badge>
      )}
    </Button>
  )
}

export const SocialProviders = memo<SocialProvidersProps>(
  ({ providers, redirectTo = pathsConfig.app.home, browser }) => {
    const { t } = useTranslation('auth')
    const { provider: actualProvider, setProvider, isSubmitting, setIsSubmitting } = useAuthFormStore()
    const [browserState, setBrowserState] = useState<BrowserState>('idle')

    useEffect(() => {
      if (!browser) return
      return browser.onFinished(outcome => {
        if (outcome === 'signed-in') window.location.href = redirectTo
        else setBrowserState('failed')
      })
    }, [browser, redirectTo])

    const startInBrowser = async (target: BrowserSignIn, provider: SocialProviderType) => {
      setProvider(provider)
      setBrowserState('waiting')
      const opened = await target.start(provider).catch(() => false)
      if (!opened) setBrowserState('unavailable')
    }

    const signIn = useMutation({
      ...auth.mutations.signIn.social,
      onMutate: ({ provider }) => {
        setProvider(provider as SocialProviderType)
        setIsSubmitting(true)
      },
      onSettled: () => {
        setIsSubmitting(false)
      }
    })

    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {Object.values(providers).map(provider => (
            <SocialProvider
              key={provider}
              provider={provider}
              isSubmitting={isSubmitting}
              onClick={() =>
                browser
                  ? void startInBrowser(browser, provider)
                  : signIn.mutate({
                      provider,
                      callbackURL: redirectTo,
                      errorCallbackURL: pathsConfig.auth.error
                    })
              }
              actualProvider={actualProvider}
            />
          ))}
        </div>
        {browserState === 'waiting' && (
          <p role="status" data-testid="browser-sign-in-waiting" className="text-muted-foreground text-sm">
            {t('desktop.app.waiting')}
          </p>
        )}
        {(browserState === 'failed' || browserState === 'unavailable') && (
          <p role="alert" data-testid={`browser-sign-in-${browserState}`} className="text-destructive text-sm">
            {t(`desktop.app.${browserState}`)}
          </p>
        )}
      </div>
    )
  }
)

SocialProviders.displayName = 'SocialProviders'
