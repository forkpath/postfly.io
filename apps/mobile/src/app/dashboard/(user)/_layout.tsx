import type { Icon } from '@libs/ui-native'

import { Tabs } from 'expo-router'
import { Easing } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Icons } from '@libs/ui-native'

import { TabHeader } from '~/modules/common/layout/scaffold'
import { TabBarLabel } from '~/modules/common/styled'
import { LibraryUploadButton } from '~/modules/product/library-upload-button'

// Expo Router 58 removed the navigator `initialRouteName` prop; keep `index` as the back anchor.
export const unstable_settings = {
  anchor: 'index'
}

/**
 * 底部标签栏，顺序即产品 IA：Radar · Library · Capture · Publish · Me（D-063）。
 * `index` 是 Radar：打开 App 默认进入它。工作区切换、任务进度和各项设置都在 Me 里，标签页顶部只有标题。
 */
const TABS = [
  { name: 'index', label: 'radar', icon: Icons.Radar },
  { name: 'library', label: 'library', icon: Icons.LayoutGrid },
  { name: 'capture', label: 'capture', icon: Icons.Camera },
  { name: 'publish', label: 'publish', icon: Icons.SendHorizontal },
  { name: 'me', label: 'me', icon: Icons.UserRound }
] as const satisfies ReadonlyArray<{ name: string; label: string; icon: Icon }>

export default function UserLayout() {
  const { t } = useTranslation('product')

  return (
    <Tabs
      // 从 Me 进入设置子页面后，系统返回键回到 Me，而不是第一个标签。
      backBehavior="history"
      screenOptions={{
        header: ({ options }) => (
          <TabHeader title={options.title ?? ''} right={options.headerRight?.({ canGoBack: false })} />
        ),
        tabBarStyle: {
          paddingTop: 4
        },
        animation: 'fade',
        transitionSpec: {
          animation: 'timing',
          config: {
            duration: 200,
            easing: Easing.inOut(Easing.ease)
          }
        }
      }}
    >
      {TABS.map(({ name, label, icon: TabIcon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: t(`nav.${label}`),
            tabBarButtonTestID: `tab-${label}`,
            ...(name === 'library' && { headerRight: () => <LibraryUploadButton /> }),
            tabBarIcon: ({ focused }) => (
              <TabIcon
                size={24}
                className={cn('text-muted-foreground', {
                  'text-primary': focused
                })}
              />
            ),
            tabBarLabel: TabBarLabel
          }}
        />
      ))}
      {/* 设置的各个子页面从 Me 进入，不占标签位。 */}
      <Tabs.Screen name="settings" options={{ href: null, headerShown: false }} />
    </Tabs>
  )
}
