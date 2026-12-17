import type { Icon } from '@libs/ui-native'

import { View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Text } from '@libs/ui-native'

interface ProductEmptyProps {
  readonly icon: Icon
  readonly title: string
  readonly description: string
  readonly comingSoon?: boolean
  readonly testID?: string
}

/** 还没有内容、或后续版本才开放的页面的空状态。 */
export function ProductEmpty({
  icon: IconComponent,
  title,
  description,
  comingSoon = false,
  testID
}: ProductEmptyProps) {
  const { t } = useTranslation('product')

  return (
    <View testID={testID} className="bg-background flex-1 items-center justify-center gap-3 px-10">
      <View className="bg-muted size-16 items-center justify-center rounded-3xl">
        <IconComponent size={28} className="text-muted-foreground" />
      </View>
      <Text className="font-sans-medium text-center text-lg">{title}</Text>
      <Text className="text-muted-foreground text-center text-sm leading-5">{description}</Text>
      {comingSoon && (
        <View className="bg-muted mt-1 rounded-full px-3 py-1">
          <Text className="text-muted-foreground text-xs">{t('empty.comingSoon')}</Text>
        </View>
      )}
    </View>
  )
}
