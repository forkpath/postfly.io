import { Stack } from 'expo-router'

import { useTranslation } from '@libs/i18n'

import { pathsConfig } from '~/config/paths'
import { backOr } from '~/modules/common/layout/back'
import { BaseHeader } from '~/modules/common/layout/header'

/**
 * 工作区的页面：设置、改名、成员。和账号页面一样从 Me 推入，返回键回到打开它的那一页（D-068）。
 * 以前这里是一组独立的标签页，进来后既没有返回键，也回不到产品的标签页。
 */
const TITLES = {
  'settings/index': ['product', 'me.workspaceSettings'],
  'settings/name': ['common', 'name'],
  members: ['common', 'members']
} as const

const isTitled = (route: string): route is keyof typeof TITLES => route in TITLES

export default function OrganizationLayout() {
  const { t } = useTranslation(['common', 'product'])
  const { organization, user } = pathsConfig.dashboard

  return (
    <Stack
      screenOptions={({ route }) => ({
        header: () => {
          const [ns, key] = isTitled(route.name) ? TITLES[route.name] : (['common', 'settings'] as const)
          const parent = route.name === 'settings/name' ? organization.settings.index : user.me
          return <BaseHeader title={t(`${ns}:${key}`)} onBack={backOr(parent)} />
        },
        animation: 'fade',
        animationDuration: 200
      })}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
    </Stack>
  )
}
