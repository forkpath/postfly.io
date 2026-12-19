import type { Icon } from '@libs/ui-native'

import { Tabs } from 'expo-router'
import { Easing } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Icons } from '@libs/ui-native'

import { UserHeader } from '~/modules/common/layout/header'
import { TabBarLabel } from '~/modules/common/styled'
import { ProductProvider } from '~/modules/product/product-provider'

// Expo Router 58 removed the navigator `initialRouteName` prop; keep `index` as the back anchor.
export const unstable_settings = {
  anchor: 'index'
}

/** 底部标签栏，顺序即产品 IA：Home · Library · Capture · Radar · Publish。 */
const TABS = [
  { name: 'index', label: 'home', icon: Icons.House },
  { name: 'library', label: 'library', icon: Icons.LayoutGrid },
  { name: 'capture', label: 'capture', icon: Icons.Camera },
  { name: 'radar', label: 'radar', icon: Icons.Radar },
  { name: 'publish', label: 'publish', icon: Icons.SendHorizontal }
] as const satisfies ReadonlyArray<{ name: string; label: string; icon: Icon }>

export default function UserLayout() {
  const { t } = useTranslation('product')

  return (
    <ProductProvider>
      <Tabs
        screenOptions={{
          header: () => <UserHeader />,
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
        {/* 设置从顶栏进入，不占标签位。 */}
        <Tabs.Screen name="settings" options={{ href: null, headerShown: false }} />
        {/* 资产详情从 Library 的条目进入，留在标签页里，底部标签栏不消失。 */}
        <Tabs.Screen name="asset/[id]" options={{ href: null, headerShown: false }} />
      </Tabs>
    </ProductProvider>
  )
}
