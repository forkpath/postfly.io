import { Alert } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Button, Icons, Text } from '@libs/ui-native'

import { useDeviceUpload } from './use-device-upload'

/** The Library tab's header action: pick photos or files from this phone and upload them. */
export function LibraryUploadButton() {
  const { t } = useTranslation('product')
  const { pick, picking } = useDeviceUpload()

  return (
    <Button
      testID="library-upload"
      size="sm"
      disabled={picking !== null}
      onPress={() =>
        Alert.alert(t('library.upload'), undefined, [
          { text: t('capture.pick'), onPress: () => void pick('photos') },
          { text: t('capture.pickFiles'), onPress: () => void pick('files') },
          { text: t('capture.cancel'), style: 'cancel' }
        ])
      }
    >
      <Icons.Upload size={16} className="text-primary-foreground" />
      <Text>{t('library.upload')}</Text>
    </Button>
  )
}
