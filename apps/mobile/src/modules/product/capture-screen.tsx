import { Linking, View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Button, Icons, Text } from '@libs/ui-native'

import { ScrollView } from '~/modules/common/styled'

import { UploadList } from './upload-list'
import { useDeviceUpload } from './use-device-upload'

export function CaptureScreen() {
  const { t } = useTranslation('product')
  const { pick, picking, problem } = useDeviceUpload()

  return (
    <ScrollView
      className="bg-background"
      contentContainerClassName="grow items-center gap-6 px-6 py-6"
      showsVerticalScrollIndicator={false}
    >
      <View className="items-center gap-3 pt-8">
        <View className="bg-muted size-16 items-center justify-center rounded-3xl">
          <Icons.Camera size={28} className="text-muted-foreground" />
        </View>
        <Text className="text-muted-foreground text-center text-sm leading-5">{t('capture.description')}</Text>
      </View>

      <View className="w-full gap-3">
        <Button testID="capture-pick" disabled={picking !== null} onPress={() => void pick('photos')}>
          <Icons.Upload size={18} className="text-primary-foreground" />
          <Text>{picking === 'photos' ? t('capture.picking') : t('capture.pick')}</Text>
        </Button>
        <Button
          testID="capture-pick-files"
          variant="outline"
          disabled={picking !== null}
          onPress={() => void pick('files')}
        >
          <Icons.FileText size={18} className="text-foreground" />
          <Text>{picking === 'files' ? t('capture.pickingFiles') : t('capture.pickFiles')}</Text>
        </Button>
      </View>

      {problem && (
        <View testID={`capture-${problem}`} className="w-full items-center gap-3">
          <Text className="text-destructive text-center text-sm">{t(`capture.${problem}`)}</Text>
          {problem === 'permissionDenied' && (
            <Button variant="outline" onPress={() => void Linking.openSettings()}>
              <Text>{t('capture.openSettings')}</Text>
            </Button>
          )}
        </View>
      )}

      <UploadList />

      <Text className="text-muted-foreground mt-auto text-center text-xs">{t('capture.later')}</Text>
    </ScrollView>
  )
}
