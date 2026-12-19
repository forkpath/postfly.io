import { useState } from 'react'

import { Linking, View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Button, Icons, Text } from '@libs/ui-native'

import { ScrollView } from '~/modules/common/styled'

import { AudioCapturePanel } from './audio-capture-panel'
import { UploadList } from './upload-list'
import { useDeviceUpload } from './use-device-upload'

/** 拍摄页的三种方式，在同一页切换（C-4.1、C-4.2）。 */
const MODES = ['photo', 'video', 'audio'] as const
type CaptureMode = (typeof MODES)[number]

const MODE_ICON = { photo: Icons.Camera, video: Icons.Video, audio: Icons.Music } as const

export function CaptureScreen() {
  const { t } = useTranslation('product')
  const { pick, picking, problem } = useDeviceUpload()
  const [mode, setMode] = useState<CaptureMode>('photo')
  const ModeIcon = MODE_ICON[mode]

  return (
    <ScrollView
      className="bg-background"
      contentContainerClassName="grow items-center gap-6 px-6 py-6"
      showsVerticalScrollIndicator={false}
    >
      <View className="items-center gap-3 pt-8">
        <View className="bg-muted size-16 items-center justify-center rounded-3xl">
          <ModeIcon size={28} className="text-muted-foreground" />
        </View>
        <Text className="text-muted-foreground text-center text-sm leading-5">{t('capture.description')}</Text>
      </View>

      <View className="w-full gap-3">
        <View className="bg-muted flex-row gap-1 rounded-2xl p-1">
          {MODES.map(item => (
            <Button
              key={item}
              testID={`capture-mode-${item}`}
              size="sm"
              variant={mode === item ? 'default' : 'ghost'}
              className="flex-1"
              accessibilityState={{ selected: mode === item }}
              onPress={() => setMode(item)}
            >
              <Text>{t(`capture.mode.${item}`)}</Text>
            </Button>
          ))}
        </View>

        {mode === 'photo' && (
          <Button testID="capture-take-photo" disabled={picking !== null} onPress={() => void pick('takePhoto')}>
            <Icons.Camera size={18} className="text-primary-foreground" />
            <Text>{t('capture.takePhoto')}</Text>
          </Button>
        )}
        {mode === 'video' && (
          <Button testID="capture-record-video" disabled={picking !== null} onPress={() => void pick('recordVideo')}>
            <Icons.Video size={18} className="text-primary-foreground" />
            <Text>{t('capture.recordVideo')}</Text>
          </Button>
        )}
        {mode === 'audio' && <AudioCapturePanel />}
      </View>

      <View className="w-full gap-3">
        <Text className="text-muted-foreground text-center text-xs">{t('capture.orChoose')}</Text>
        <Button testID="capture-pick" variant="outline" disabled={picking !== null} onPress={() => void pick('photos')}>
          <Icons.Upload size={18} className="text-foreground" />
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
    </ScrollView>
  )
}
