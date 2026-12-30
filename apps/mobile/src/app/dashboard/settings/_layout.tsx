import { Stack } from 'expo-router'

import { useTranslation } from '@libs/i18n'

import { pathsConfig } from '~/config/paths'
import { backOr } from '~/modules/common/layout/back'
import { BaseHeader } from '~/modules/common/layout/header'

/**
 * 账号与偏好的各个页面。它们从 Me 推入，盖在标签页之上，返回键回到打开它的那一页（D-068）。
 * 不能把它们放成隐藏的标签：Expo Router 58 会把隐藏标签的地址重定向到第一个标签。
 */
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
          header: () => <BaseHeader title={t('billing')} onBack={backOr(pathsConfig.dashboard.user.me)} />
        }}
      />
    </Stack>
  )
}
