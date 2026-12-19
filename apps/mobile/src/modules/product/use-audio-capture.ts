import { useCallback, useEffect, useRef, useState } from 'react'

import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState
} from 'expo-audio'
import { File } from 'expo-file-system'

import { logger } from '@libs/common'

import { fileCandidate } from './file-upload'
import { useProduct } from './product-provider'

export type AudioCaptureProblem = 'microphoneDenied' | 'recordFailed'

/** idle：还没录；recording：正在录；review：录完了，等用户试听后保存或重录。 */
export type AudioCapturePhase = 'idle' | 'recording' | 'review'

export interface AudioTake {
  uri: string
  durationMs: number
}

const currentDate = () => new Date()
const pad = (value: number) => String(value).padStart(2, '0')

/** 录音的文件名：带上录制时刻，资产库里能分清是哪一条。 */
export function recordingName(at: Date): string {
  const day = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}`
  const time = `${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`
  return `recording-${day}-${time}.m4a`
}

function remove(uri: string) {
  try {
    const file = new File(uri)
    if (file.exists) file.delete()
  } catch (error) {
    // 删不掉只是多占一点缓存，系统会清理；不打断用户。
    logger.error('Failed to delete a discarded recording', error)
  }
}

/**
 * 录音直传（C-4.2）：开始、停止、试听后保存或重录。保存时把录好的文件加入上传队列，
 * 来源记为「拍摄」；重录或离开页面时删掉没保存的文件。
 */
export function useAudioCapture(now: () => Date = currentDate) {
  const { uploads } = useProduct()
  const { start } = uploads
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY)
  const { durationMillis } = useAudioRecorderState(recorder, 500)
  const [phase, setPhase] = useState<AudioCapturePhase>('idle')
  const [take, setTake] = useState<AudioTake | null>(null)
  const [problem, setProblem] = useState<AudioCaptureProblem | null>(null)
  const [busy, setBusy] = useState(false)
  const unsaved = useRef<string | null>(null)

  const begin = useCallback(async () => {
    setProblem(null)
    setBusy(true)
    try {
      const permission = await requestRecordingPermissionsAsync()
      if (!permission.granted) {
        setProblem('microphoneDenied')
        return
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      await recorder.prepareToRecordAsync()
      recorder.record()
      setPhase('recording')
    } catch (error) {
      logger.error('Failed to start recording', error)
      setProblem('recordFailed')
    } finally {
      setBusy(false)
    }
  }, [recorder])

  const finish = useCallback(async () => {
    setBusy(true)
    try {
      const durationMs = recorder.getStatus().durationMillis
      await recorder.stop()
      // 关掉录音模式，试听才会从扬声器而不是听筒出声。
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
      const uri = recorder.uri
      if (!uri) throw new Error('The recorder produced no file')
      unsaved.current = uri
      setTake({ uri, durationMs })
      setPhase('review')
    } catch (error) {
      logger.error('Failed to finish recording', error)
      setProblem('recordFailed')
      setPhase('idle')
    } finally {
      setBusy(false)
    }
  }, [recorder])

  const discard = useCallback(() => {
    if (unsaved.current) remove(unsaved.current)
    unsaved.current = null
    setTake(null)
    setPhase('idle')
  }, [])

  const save = useCallback(() => {
    if (!take) return
    try {
      start([fileCandidate({ uri: take.uri, name: recordingName(now()), mime: 'audio/mp4', source: 'capture' })])
      unsaved.current = null
      setTake(null)
      setPhase('idle')
    } catch (error) {
      logger.error('Failed to queue a recording', error)
      setProblem('recordFailed')
    }
  }, [now, start, take])

  // 离开页面时，没保存的那一条不留在缓存里。
  useEffect(
    () => () => {
      if (unsaved.current) remove(unsaved.current)
    },
    []
  )

  return {
    phase,
    take,
    problem,
    busy,
    elapsedMs: phase === 'recording' ? durationMillis : 0,
    begin,
    finish,
    discard,
    save
  }
}
