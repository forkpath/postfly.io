import { Stack } from 'expo-router'

import { capitalize } from '@libs/common'
import { isKey, useTranslation } from '@libs/i18n'

import { pathsConfig } from '~/config/paths'
import { backOr } from '~/modules/common/layout/back'
import { BaseHeader } from '~/modules/common/layout/header'

export default function GeneralLayout() {
  const { t, i18n } = useTranslation('common')

  return (
    <Stack
      screenOptions={({ route }) => {
        const name = route.name

        return {
          header: () => (
            <BaseHeader
              title={isKey(name, i18n, 'common') ? t(name) : capitalize(name)}
              onBack={backOr(pathsConfig.dashboard.user.me)}
            />
          ),
          animation: 'fade',
          animationDuration: 200
        }
      }}
    />
  )
}
