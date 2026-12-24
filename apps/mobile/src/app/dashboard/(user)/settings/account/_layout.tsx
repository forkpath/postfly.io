import { router, Stack } from 'expo-router'

import { capitalize } from '@libs/common'
import { isKey, useTranslation } from '@libs/i18n'

import { pathsConfig } from '~/config/paths'
import { BaseHeader } from '~/modules/common/layout/header'

/**
 * 返回去哪里由页面决定，不看历史：姓名、邮箱是从个人资料页进来的，回个人资料页；
 * 其余页面（个人资料、密码、两步验证、已登录设备、关联账号）都是从 Me 直接进来的，回 Me（D-063）。
 */
const FROM_PROFILE = new Set(['name', 'email'])
const parentOf = (route: string) =>
  FROM_PROFILE.has(route) ? pathsConfig.dashboard.user.settings.account.index : pathsConfig.dashboard.user.me

export default function AccountLayout() {
  const { t, i18n } = useTranslation('common')

  return (
    <Stack
      screenOptions={({ route }) => {
        const name = route.name === 'index' ? 'profile' : route.name

        return {
          header: () => (
            <BaseHeader
              title={isKey(name, i18n, 'common') ? t(name) : capitalize(name)}
              onBack={() => router.navigate(parentOf(route.name))}
            />
          ),
          animation: 'fade',
          animationDuration: 200
        }
      }}
    />
  )
}
