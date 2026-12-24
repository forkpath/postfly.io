import { Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button, Icons, Text } from '@libs/ui-native'

interface BaseHeaderProps {
  readonly onBack?: () => void
  readonly title?: string
}

export const BaseHeader = ({ onBack, title }: BaseHeaderProps) => {
  const insets = useSafeAreaInsets()

  return (
    <View
      className="bg-background"
      style={{
        paddingTop: Platform.select({
          ios: insets.top + 8,
          android: insets.top + 16
        })
      }}
    >
      {/* 返回键、标题、等宽的占位排成一行：标题始终居中，也不会盖在返回键上。 */}
      <View className="h-12 w-full flex-row items-center gap-3 px-6 pb-1">
        <View className="size-10">
          {onBack && (
            <Button testID="navigation-back" size="icon" variant="outline" onPress={() => onBack()}>
              <Icons.ChevronLeft width={22} height={22} className="text-muted-foreground" />
            </Button>
          )}
        </View>
        <Text className="font-sans-medium mt-0.5 flex-1 text-center leading-none" numberOfLines={1}>
          {title ?? ''}
        </Text>
        <View className="size-10" />
      </View>
    </View>
  )
}
