import { Stack } from 'expo-router'

import { capitalize } from '@libs/common'
import { isKey, useTranslation } from '@libs/i18n'

import { pathsConfig } from '~/config/paths'
import { backOr } from '~/modules/common/layout/back'
import { BaseHeader } from '~/modules/common/layout/header'

/**
 * 返回键回到打开这一页的地方：姓名、邮箱从个人资料页进来，其余页面从 Me 进来。
 * 没有上一页时（直接打开），姓名、邮箱回个人资料页，其余回 Me（D-068）。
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
              onBack={backOr(parentOf(route.name))}
            />
          ),
          animation: 'fade',
          animationDuration: 200
        }
      }}
    />
  )
}
