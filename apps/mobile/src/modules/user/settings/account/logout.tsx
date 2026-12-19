import { useMutation } from '@tanstack/react-query'

import { router } from 'expo-router'
import { Alert } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Icons, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'
import { authClient } from '~/lib/auth'
import { auth } from '~/modules/auth/lib/api'
import { SettingsTile } from '~/modules/common/settings-tile'
import { Spinner } from '~/modules/common/spinner'
import { disablePush } from '~/modules/product/push'

export const Logout = () => {
  const { t } = useTranslation(['common', 'auth'])
  const { refetch } = authClient.useListOrganizations()

  const signOut = useMutation({
    ...auth.mutations.signOut,
    onSuccess: async () => {
      await refetch()
      router.replace(pathsConfig.index)
    }
  })

  return (
    <>
      <SettingsTile
        icon={Icons.LogOut}
        onPress={() => {
          Alert.alert(t('logout.cta'), t('logout.confirm'), [
            {
              text: t('cancel'),
              style: 'cancel'
            },
            {
              text: t('logout.cta'),
              style: 'destructive',
              // 先让服务端停止向这台手机推送，再退出；停不掉也不拦着退出。
              onPress: () => void disablePush().then(() => signOut.mutate(undefined))
            }
          ])
        }}
      >
        <Text>{t('logout.cta')}</Text>
      </SettingsTile>
      {signOut.isPending && <Spinner />}
    </>
  )
}
