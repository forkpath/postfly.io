import { router, Stack } from 'expo-router'

import { useTranslation } from '@libs/i18n'

import { pathsConfig } from '~/config/paths'
import { BaseHeader } from '~/modules/common/layout/header'

/** 设置的各个子页面。它们都从 Me 进入，所以没有自己的首页，返回一律回到 Me（D-063）。 */
const backToMe = () => router.navigate(pathsConfig.dashboard.user.me)

export default function SettingsLayout() {
  const { t } = useTranslation('common')
  return (
    <Stack
      screenOptions={{
        animation: 'fade',
        animationDuration: 200
      }}
    >
      <Stack.Screen name="general" options={{ headerShown: false }} />
      <Stack.Screen name="account" options={{ headerShown: false }} />
      <Stack.Screen
        name="billing"
        options={{
          header: () => <BaseHeader title={t('billing')} onBack={backToMe} />
        }}
      />
    </Stack>
  )
}
