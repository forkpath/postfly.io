import { render, screen, userEvent } from '@testing-library/react-native'
import * as ImagePicker from 'expo-image-picker'

import { clock } from '~/modules/product/audio-capture-panel'
import { CaptureScreen } from '~/modules/product/capture-screen'
import { recordingName } from '~/modules/product/use-audio-capture'

const mockStart = jest.fn()
const mockRecorder = {
  uri: null as string | null,
  prepareToRecordAsync: jest.fn(async () => undefined),
  record: jest.fn(),
  stop: jest.fn(async () => {
    mockRecorder.uri = 'file:///cache/take-1.m4a'
  }),
  getStatus: jest.fn(() => ({ durationMillis: 65_400 }))
}
const mockPermission = jest.fn(async () => ({ granted: true }))
const mockAudioMode = jest.fn<Promise<void>, [Record<string, boolean>]>(async () => undefined)
const mockPlayer = { play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(async () => undefined) }
const mockDeleted: string[] = []

// Boundaries: the system camera and pickers, the native recorder and player, the native file module
// and the upload queue. The screen, the audio panel and both hooks are real.
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true, assets: null })),
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn()
}))
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }))
jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  requestRecordingPermissionsAsync: () => mockPermission(),
  setAudioModeAsync: (mode: Record<string, boolean>) => mockAudioMode(mode),
  useAudioRecorder: () => mockRecorder,
  useAudioRecorderState: () => ({ durationMillis: 3000 }),
  useAudioPlayer: () => mockPlayer,
  useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 65 })
}))
jest.mock('expo-file-system', () => ({
  UploadType: { BINARY_CONTENT: 0 },
  File: class {
    size = 20_480
    exists = true
    uri: string
    constructor(uri: string) {
      this.uri = uri
    }
    delete() {
      mockDeleted.push(this.uri)
    }
  }
}))
jest.mock('@libs/common', () => ({ logger: { error: jest.fn() } }))
jest.mock('@libs/ui-native', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  const Nothing = () => null
  return {
    Button: Native.Pressable,
    Text: Native.Text,
    Progress: Nothing,
    Icons: { Camera: Nothing, Video: Nothing, Music: Nothing, Upload: Nothing, FileText: Nothing }
  }
})
jest.mock('@libs/i18n', () => {
  const t = (key: string, options?: { length?: string }) => (options?.length ? `${key} ${options.length}` : key)
  return { useTranslation: () => ({ t }) }
})
jest.mock('~/modules/common/styled', () => ({
  ScrollView: jest.requireActual<typeof import('react-native')>('react-native').ScrollView
}))
jest.mock('~/modules/product/product-provider', () => ({
  useProduct: () => ({ uploads: { start: mockStart, items: [] } })
}))

async function open() {
  await render(<CaptureScreen />)
  return userEvent.setup()
}

beforeEach(() => {
  jest.clearAllMocks()
  mockRecorder.uri = null
  mockDeleted.length = 0
  mockPermission.mockResolvedValue({ granted: true })
})

describe('@m1.4 C-4.1 C-4.2 capturing on the phone', () => {
  it('switches between photo, video and audio on one page', async () => {
    const user = await open()
    expect(screen.getByTestId('capture-take-photo')).toBeOnTheScreen()

    await user.press(screen.getByTestId('capture-mode-video'))
    expect(screen.getByTestId('capture-record-video')).toBeOnTheScreen()
    expect(screen.queryByTestId('capture-take-photo')).toBeNull()

    await user.press(screen.getByTestId('capture-mode-audio'))
    expect(screen.getByTestId('capture-audio-start')).toBeOnTheScreen()
    expect(screen.queryByTestId('capture-record-video')).toBeNull()
    // Choosing existing files stays available in every mode.
    expect(screen.getByTestId('capture-pick')).toBeOnTheScreen()
    expect(screen.getByTestId('capture-pick-files')).toBeOnTheScreen()
  })

  it('opens the system camera for a video from the video mode', async () => {
    const user = await open()

    await user.press(screen.getByTestId('capture-mode-video'))
    await user.press(screen.getByTestId('capture-record-video'))

    expect(ImagePicker.launchCameraAsync).toHaveBeenCalledWith({ mediaTypes: ['videos'], quality: 1 })
  })

  it('records, lets the user listen, and saves the recording to the upload queue as captured audio', async () => {
    const user = await open()
    await user.press(screen.getByTestId('capture-mode-audio'))

    await user.press(screen.getByTestId('capture-audio-start'))
    expect(mockAudioMode).toHaveBeenLastCalledWith({ allowsRecording: true, playsInSilentMode: true })
    expect(mockRecorder.prepareToRecordAsync).toHaveBeenCalledTimes(1)
    expect(mockRecorder.record).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('capture-audio-elapsed')).toHaveTextContent('0:03')

    await user.press(screen.getByTestId('capture-audio-stop'))
    expect(mockRecorder.stop).toHaveBeenCalledTimes(1)
    expect(mockAudioMode).toHaveBeenLastCalledWith({ allowsRecording: false, playsInSilentMode: true })
    expect(screen.getByTestId('capture-audio-length')).toHaveTextContent('capture.audio.length 1:05')

    await user.press(screen.getByTestId('capture-audio-play'))
    expect(mockPlayer.play).toHaveBeenCalledTimes(1)

    await user.press(screen.getByTestId('capture-audio-save'))
    expect(mockStart).toHaveBeenCalledTimes(1)
    const [queued] = mockStart.mock.calls[0]?.[0] ?? []
    expect(queued).toMatchObject({ mime: 'audio/mp4', size: 20_480, source: 'capture' })
    expect(queued.name).toMatch(/^recording-\d{8}-\d{6}\.m4a$/)
    expect(queued.local.uri).toBe('file:///cache/take-1.m4a')
    expect(mockDeleted).toEqual([])
    expect(screen.getByTestId('capture-audio-start')).toBeOnTheScreen()
  })

  it('deletes a recording the user chooses to record again, and queues nothing', async () => {
    const user = await open()
    await user.press(screen.getByTestId('capture-mode-audio'))
    await user.press(screen.getByTestId('capture-audio-start'))
    await user.press(screen.getByTestId('capture-audio-stop'))

    await user.press(screen.getByTestId('capture-audio-discard'))

    expect(mockDeleted).toEqual(['file:///cache/take-1.m4a'])
    expect(mockStart).not.toHaveBeenCalled()
    expect(screen.getByTestId('capture-audio-start')).toBeOnTheScreen()
  })

  it('deletes an unsaved recording when the page goes away', async () => {
    const user = await open()
    await user.press(screen.getByTestId('capture-mode-audio'))
    await user.press(screen.getByTestId('capture-audio-start'))
    await user.press(screen.getByTestId('capture-audio-stop'))

    await user.press(screen.getByTestId('capture-mode-photo'))

    expect(mockDeleted).toEqual(['file:///cache/take-1.m4a'])
  })

  it('explains a refused microphone permission and does not start recording', async () => {
    mockPermission.mockResolvedValue({ granted: false })
    const user = await open()
    await user.press(screen.getByTestId('capture-mode-audio'))

    await user.press(screen.getByTestId('capture-audio-start'))

    expect(mockRecorder.record).not.toHaveBeenCalled()
    expect(screen.getByTestId('capture-audio-microphoneDenied')).toBeOnTheScreen()
    expect(screen.getByTestId('capture-audio-start')).toBeOnTheScreen()
  })

  it('reports a recording that produced no file and returns to the start', async () => {
    mockRecorder.stop.mockImplementationOnce(async () => undefined)
    const user = await open()
    await user.press(screen.getByTestId('capture-mode-audio'))
    await user.press(screen.getByTestId('capture-audio-start'))

    await user.press(screen.getByTestId('capture-audio-stop'))

    expect(screen.getByTestId('capture-audio-recordFailed')).toBeOnTheScreen()
    expect(screen.getByTestId('capture-audio-start')).toBeOnTheScreen()
    expect(mockStart).not.toHaveBeenCalled()
  })
})

describe('@m1.4 C-4.2 naming and timing a recording', () => {
  it('names a recording after the moment it was made', () => {
    expect(recordingName(new Date(2026, 11, 20, 3, 5, 9))).toBe('recording-20261220-030509.m4a')
  })

  it('shows durations as minutes and seconds', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(65_400)).toBe('1:05')
    expect(clock(600_000)).toBe('10:00')
  })
})
