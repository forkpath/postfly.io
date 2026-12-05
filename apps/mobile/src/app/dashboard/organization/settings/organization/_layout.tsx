import { router, Stack } from 'expo-router'

import { capitalize } from '@libs/common'
import { isKey, useTranslation } from '@libs/i18n'

import { BaseHeader } from '~/modules/common/layout/header'

// Expo Router 58 removed the navigator `initialRouteName` prop; keep `index` as the back anchor.
export const unstable_settings = {
  anchor: 'index'
}

export default function GeneralLayout() {
  const { t, i18n } = useTranslation('common')

  return (
    <Stack
      screenOptions={({ route }) => {
        const name = route.name === 'index' ? 'organization' : route.name

        return {
          header: () => (
            <BaseHeader
              title={isKey(name, i18n, 'common') ? t(name) : capitalize(name)}
              {...(router.canGoBack() && {
                onBack: () => router.back()
              })}
            />
          ),
          animation: 'fade',
          animationDuration: 200
        }
      }}
    />
  )
}
