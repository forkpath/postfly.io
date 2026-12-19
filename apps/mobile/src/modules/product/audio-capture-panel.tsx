import type { AudioTake } from './use-audio-capture'

import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import { Linking, View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Button, Icons, Text } from '@libs/ui-native'

import { useAudioCapture } from './use-audio-capture'

/** 把毫秒显示成 分:秒，例如 1:05。 */
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function Preview({ take }: { take: AudioTake }) {
  const { t } = useTranslation('product')
  const player = useAudioPlayer(take.uri)
  const status = useAudioPlayerStatus(player)

  const toggle = () => {
    if (status.playing) {
      player.pause()
      return
    }
    // 放完一遍后再点，从头放。
    const ended = status.duration > 0 && status.currentTime >= status.duration
    if (ended) void player.seekTo(0).then(() => player.play())
    else player.play()
  }

  return (
    <Button testID="capture-audio-play" variant="outline" onPress={toggle}>
      <Icons.Music size={18} className="text-foreground" />
      <Text>{status.playing ? t('capture.audio.pause') : t('capture.audio.play')}</Text>
    </Button>
  )
}

/** 录音：开始、停止，试听后保存到资产库或重录（C-4.2）。 */
export function AudioCapturePanel() {
  const { t } = useTranslation('product')
  const { phase, take, problem, busy, elapsedMs, begin, finish, discard, save } = useAudioCapture()

  return (
    <View testID={`capture-audio-${phase}`} className="w-full gap-3">
      {phase === 'idle' && (
        <Button testID="capture-audio-start" disabled={busy} onPress={() => void begin()}>
          <Icons.Music size={18} className="text-primary-foreground" />
          <Text>{t('capture.audio.start')}</Text>
        </Button>
      )}

      {phase === 'recording' && (
        <>
          <Text testID="capture-audio-elapsed" className="text-center text-3xl font-semibold tabular-nums">
            {clock(elapsedMs)}
          </Text>
          <Button testID="capture-audio-stop" variant="destructive" disabled={busy} onPress={() => void finish()}>
            <Text>{t('capture.audio.stop')}</Text>
          </Button>
        </>
      )}

      {phase === 'review' && take && (
        <>
          <Text testID="capture-audio-length" className="text-muted-foreground text-center text-sm">
            {t('capture.audio.length', { length: clock(take.durationMs) })}
          </Text>
          <Preview take={take} />
          <View className="flex-row gap-3">
            <Button testID="capture-audio-discard" variant="outline" className="flex-1" onPress={discard}>
              <Text>{t('capture.audio.discard')}</Text>
            </Button>
            <Button testID="capture-audio-save" className="flex-1" onPress={save}>
              <Text>{t('capture.audio.save')}</Text>
            </Button>
          </View>
        </>
      )}

      {problem && (
        <View testID={`capture-audio-${problem}`} className="items-center gap-3">
          <Text className="text-destructive text-center text-sm">{t(`capture.${problem}`)}</Text>
          {problem === 'microphoneDenied' && (
            <Button variant="outline" onPress={() => void Linking.openSettings()}>
              <Text>{t('capture.openSettings')}</Text>
            </Button>
          )}
        </View>
      )}
    </View>
  )
}
