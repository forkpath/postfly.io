import type { ThemeConfig } from '@libs/ui-core'

import { memo } from 'react'

import { FlatList, View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { cn, ThemeMode } from '@libs/ui-core'

import { Button } from './button'
import { Icons } from './icons'
import { Label } from './label'
import { Text } from './text'

interface ThemeCustomizerProps {
  readonly config: ThemeConfig
  readonly onChange: (config: ThemeConfig) => void
}

export const MODE_ICONS = {
  [ThemeMode.LIGHT]: Icons.Sun,
  [ThemeMode.DARK]: Icons.Moon,
  [ThemeMode.SYSTEM]: Icons.SunMoon
} as const

export const ThemeCustomizer = memo<ThemeCustomizerProps>(({ config, onChange }) => {
  const { t } = useTranslation('common')

  return (
    <View className="mt-2 flex-1 items-center gap-4">
      <View className="w-full gap-1.5">
        <Label nativeID="mode" className="text-xs">
          {t('theme.mode.label')}
        </Label>
        <FlatList
          bounces={false}
          showsVerticalScrollIndicator={false}
          numColumns={3}
          data={Object.values(ThemeMode)}
          columnWrapperClassName="gap-2"
          contentContainerClassName="gap-2"
          renderItem={({ item }) => {
            const isActive = config.mode === item
            const Icon = MODE_ICONS[item]

            return (
              <Button
                variant="outline"
                key={item}
                onPress={() => onChange({ ...config, mode: item })}
                hitSlop={2}
                className={cn(
                  'grow basis-24 flex-row justify-start gap-2 px-3 capitalize',
                  isActive && 'border-primary dark:border-primary border-2'
                )}
              >
                <Icon className="text-foreground shrink-0" width={18} height={18} />
                <Text className="text-sm capitalize">{t(`theme.mode.${item}`)}</Text>
              </Button>
            )
          }}
        />
      </View>
    </View>
  )
})

ThemeCustomizer.displayName = 'ThemeCustomizer'
