import { Linking, View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Button, Icons, Text } from '@libs/ui-native'

import { ScrollView } from '~/modules/common/styled'

import { UploadList } from './upload-list'
import { usePhotoUpload } from './use-photo-upload'

export function CaptureScreen() {
  const { t } = useTranslation('product')
  const { pick, picking, problem } = usePhotoUpload()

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

      <Button testID="capture-pick" className="w-full" disabled={picking} onPress={() => void pick()}>
        <Icons.Upload size={18} className="text-primary-foreground" />
        <Text>{picking ? t('capture.picking') : t('capture.pick')}</Text>
      </Button>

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
