import * as Linking from 'expo-linking'
import { View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Button, Text } from '@libs/ui-native'

import { usePushSetting } from '~/modules/product/use-push'

/** 设置 → 通用 → 通知：这台手机是否接收「任务完成」的推送。 */
export default function Notifications() {
  const { t } = useTranslation('product')
  const { status, working, turnOn } = usePushSetting()

  return (
    <View className="bg-background flex-1 gap-6 px-6 py-6">
      <View className="gap-2">
        <Text className="font-sans-bold text-xl">{t('push.title')}</Text>
        <Text className="text-muted-foreground">{t('push.description')}</Text>
      </View>
      {status && (
        <View testID={`push-status-${status}`} className="border-border bg-card gap-3 rounded-2xl border px-4 py-4">
          <Text>{t(`push.status.${status}`)}</Text>
          {status === 'off' && (
            <Button testID="push-turn-on" onPress={turnOn} disabled={working}>
              <Text>{t('push.turnOn')}</Text>
            </Button>
          )}
          {status === 'blocked' && (
            <Button testID="push-open-settings" variant="outline" onPress={() => void Linking.openSettings()}>
              <Text>{t('push.openSettings')}</Text>
            </Button>
          )}
        </View>
      )}
    </View>
  )
}
