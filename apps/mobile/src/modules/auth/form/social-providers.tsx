import type { Icon } from '@libs/ui-native'
import type { RoutePath } from 'expo-router'

import { memo } from 'react'
import { useMutation } from '@tanstack/react-query'

import { GoogleSignin, isCancelledResponse, isSuccessResponse } from '@react-native-google-signin/google-signin'
import { router } from 'expo-router'
import { Alert, View } from 'react-native'

import { SocialProvider as SocialProviderType } from '@libs/auth-contract'
import { logger } from '@libs/common'
import { Trans, useTranslation } from '@libs/i18n'
import { Badge, Button, Icons, Spin, Text } from '@libs/ui-native'

import { authConfig } from '~/config/auth'
import { pathsConfig } from '~/config/paths'
import { authClient } from '~/lib/auth'
import { mobileEnv } from '~/lib/env'
import { auth } from '~/modules/auth/lib/api'
import { signInWithGoogleNatively } from '~/modules/auth/lib/google-native'
import { isAndroid } from '~/utils/device'

interface SocialProvidersProps {
  readonly providers: SocialProviderType[]
  readonly redirectTo?: RoutePath
}

export const SocialIcons: Record<SocialProviderType, Icon> = {
  [SocialProviderType.GITHUB]: Icons.Github,
  [SocialProviderType.GOOGLE]: Icons.Google
}

const googleWebClientId = mobileEnv.auth.googleWebClientId

if (authConfig.providers.oAuth.includes(SocialProviderType.GOOGLE) && isAndroid && googleWebClientId) {
  GoogleSignin.configure({ webClientId: googleWebClientId })
}

const SocialProvider = ({
  provider,
  onPress,
  isSubmitting
}: {
  provider: SocialProviderType
  isSubmitting: boolean
  onPress: () => void
}) => {
  const { t } = useTranslation('common')
  const Icon = SocialIcons[provider]

  return (
    <Button
      key={provider}
      variant="outline"
      size="lg"
      className="relative w-full flex-row justify-center gap-2.5"
      onPress={onPress}
      disabled={isSubmitting}
    >
      {isSubmitting ? (
        <Spin>
          <Icons.Loader2 className="text-foreground size-5" />
        </Spin>
      ) : (
        <>
          <View className="size-5">
            <Icon className="text-foreground" />
          </View>
          <Text>
            <Trans
              ns="auth"
              i18nKey="login.social"
              values={{ provider }}
              components={{
                capitalize: <Text className="capitalize" />
              }}
            />
          </Text>
        </>
      )}

      {authClient.isLastUsedLoginMethod(provider) && (
        <Badge className="absolute -top-2 -right-3 shadow-sm">
          <Text>{t('lastUsed')}</Text>
        </Badge>
      )}
    </Button>
  )
}

export const SocialProviders = memo<SocialProvidersProps>(({ providers, redirectTo = pathsConfig.index }) => {
  const signIn = useMutation({
    ...auth.mutations.signIn.social,
    onSuccess: async () => {
      const session = await authClient.getSession({
        fetchOptions: { throw: true }
      })

      if (session?.session) {
        router.navigate(redirectTo)
      }
    }
  })

  const getParams = async (provider: SocialProviderType) => {
    const shared = {
      provider,
      callbackURL: redirectTo,
      errorCallbackURL: pathsConfig.setup.auth.error
    }

    if (provider === SocialProviderType.GOOGLE) {
      const native = await signInWithGoogleNatively({
        isAndroid,
        webClientId: googleWebClientId,
        hasPlayServices: () => GoogleSignin.hasPlayServices(),
        signIn: async () => {
          const response = await GoogleSignin.signIn()
          if (isCancelledResponse(response)) return false
          if (!isSuccessResponse(response)) throw new Error('Google sign-in did not complete')
          return true
        },
        getTokens: () => GoogleSignin.getTokens()
      })

      if (native.kind === 'cancelled') return null
      if (native.kind === 'tokens') return { ...shared, idToken: native.idToken }
      if (native.reason) logger.warn('Google account sheet failed, signing in through the browser', native.reason)
    }

    return shared
  }

  return (
    <View className="flex w-full items-stretch justify-center gap-2">
      {Object.values(providers).map(provider => (
        <SocialProvider
          key={provider}
          provider={provider}
          onPress={async () => {
            try {
              const params = await getParams(provider)
              if (params) signIn.mutate(params)
            } catch (error) {
              // A failed request is reported by the mutation; this is for what fails before it.
              logger.error(error)
              Alert.alert(error instanceof Error ? error.message : String(error))
            }
          }}
          isSubmitting={signIn.isPending && signIn.variables.provider === provider}
        />
      ))}
    </View>
  )
})

SocialProviders.displayName = 'SocialProviders'
