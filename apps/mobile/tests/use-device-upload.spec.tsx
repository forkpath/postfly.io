import { act, renderHook } from '@testing-library/react-native'
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'

import { PICKABLE_FILE_TYPES, useDeviceUpload } from '~/modules/product/use-device-upload'

const mockStart = jest.fn()

// Boundaries: the two system pickers, the native file module and the queue that receives the files.
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn()
}))
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }))
jest.mock('expo-file-system', () => ({
  UploadType: { BINARY_CONTENT: 0 },
  File: class {
    size = 77
    uri: string
    constructor(uri: string) {
      this.uri = uri
    }
  }
}))
jest.mock('@libs/common', () => ({ logger: { error: jest.fn() } }))
jest.mock('~/modules/product/product-provider', () => ({ useProduct: () => ({ uploads: { start: mockStart } }) }))

const permission = jest.mocked(ImagePicker.requestMediaLibraryPermissionsAsync)
const photos = jest.mocked(ImagePicker.launchImageLibraryAsync)
const files = jest.mocked(DocumentPicker.getDocumentAsync)
const cameraPermission = jest.mocked(ImagePicker.requestCameraPermissionsAsync)
const camera = jest.mocked(ImagePicker.launchCameraAsync)

type Granted = Awaited<ReturnType<typeof ImagePicker.requestMediaLibraryPermissionsAsync>>
type Photos = Awaited<ReturnType<typeof ImagePicker.launchImageLibraryAsync>>
type Files = Awaited<ReturnType<typeof DocumentPicker.getDocumentAsync>>

beforeEach(() => {
  jest.clearAllMocks()
  permission.mockResolvedValue({ granted: true } as Granted)
  cameraPermission.mockResolvedValue({ granted: true } as Granted)
})

describe('@m1.4 C-2.3 choosing what to upload on the phone', () => {
  it('queues the files chosen in the Files app with their names, types and sizes', async () => {
    files.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///cache/voice.m4a', name: 'voice.m4a', size: 1200, mimeType: 'audio/mp4', lastModified: 0 },
        { uri: 'file:///cache/draft.md', name: 'draft.md', mimeType: 'application/octet-stream', lastModified: 0 }
      ]
    } as Files)
    const { result } = await renderHook(() => useDeviceUpload())

    await act(() => result.current.pick('files'))

    expect(files).toHaveBeenCalledWith({ type: PICKABLE_FILE_TYPES, multiple: true, copyToCacheDirectory: true })
    expect(permission).not.toHaveBeenCalled()
    expect(mockStart).toHaveBeenCalledTimes(1)
    expect(mockStart.mock.calls[0]?.[0]).toMatchObject([
      { name: 'voice.m4a', mime: 'audio/mp4', size: 1200 },
      { name: 'draft.md', mime: 'text/markdown', size: 77 }
    ])
    expect(result.current).toMatchObject({ picking: null, problem: null })
  })

  it('queues photos and videos chosen in the photo library', async () => {
    photos.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/IMG_1.mov', fileName: 'IMG_1.mov', mimeType: 'video/quicktime', fileSize: 5000 }]
    } as Photos)
    const { result } = await renderHook(() => useDeviceUpload())

    await act(() => result.current.pick('photos'))

    expect(mockStart.mock.calls[0]?.[0]).toMatchObject([{ name: 'IMG_1.mov', mime: 'video/quicktime', size: 5000 }])
  })

  it('reports a refused photo permission and opens no picker', async () => {
    permission.mockResolvedValue({ granted: false } as Granted)
    const { result } = await renderHook(() => useDeviceUpload())

    await act(() => result.current.pick('photos'))

    expect(photos).not.toHaveBeenCalled()
    expect(mockStart).not.toHaveBeenCalled()
    expect(result.current.problem).toBe('permissionDenied')
  })

  it('queues nothing when the picker is dismissed', async () => {
    files.mockResolvedValue({ canceled: true, assets: null } as Files)
    const { result } = await renderHook(() => useDeviceUpload())

    await act(() => result.current.pick('files'))

    expect(mockStart).not.toHaveBeenCalled()
    expect(result.current.problem).toBeNull()
  })

  it('reports a failed pick and clears it on the next try', async () => {
    files.mockRejectedValueOnce(new Error('provider gone')).mockResolvedValue({ canceled: true, assets: null } as Files)
    const { result } = await renderHook(() => useDeviceUpload())

    await act(() => result.current.pick('files'))
    expect(result.current.problem).toBe('pickFailed')

    await act(() => result.current.pick('files'))
    expect(result.current.problem).toBeNull()
  })
})

describe('@m1.4 C-4.1 taking a photo or a video and uploading it straight away', () => {
  it('queues the photo the camera returns, at full quality, filed as captured', async () => {
    camera.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/shot.jpg', fileName: null, mimeType: 'image/jpeg', fileSize: 3100 }]
    } as Photos)
    const { result } = await renderHook(() => useDeviceUpload())

    await act(() => result.current.pick('takePhoto'))

    expect(camera).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 1 })
    expect(permission).not.toHaveBeenCalled()
    expect(mockStart.mock.calls[0]?.[0]).toMatchObject([
      { name: 'shot.jpg', mime: 'image/jpeg', size: 3100, source: 'capture' }
    ])
  })

  it('opens the camera in video mode for a recording', async () => {
    camera.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/take.mov', fileName: null, mimeType: 'video/quicktime', fileSize: 88000 }]
    } as Photos)
    const { result } = await renderHook(() => useDeviceUpload())

    await act(() => result.current.pick('recordVideo'))

    expect(camera).toHaveBeenCalledWith({ mediaTypes: ['videos'], quality: 1 })
    expect(mockStart.mock.calls[0]?.[0]).toMatchObject([
      { name: 'take.mov', mime: 'video/quicktime', size: 88000, source: 'capture' }
    ])
  })

  it('does not file a file chosen from the photo library as captured', async () => {
    photos.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/IMG_2.jpg', fileName: 'IMG_2.jpg', mimeType: 'image/jpeg', fileSize: 10 }]
    } as Photos)
    const { result } = await renderHook(() => useDeviceUpload())

    await act(() => result.current.pick('photos'))

    expect(mockStart.mock.calls[0]?.[0][0]).not.toHaveProperty('source')
  })

  it('reports a refused camera permission and does not open the camera', async () => {
    cameraPermission.mockResolvedValue({ granted: false } as Granted)
    const { result } = await renderHook(() => useDeviceUpload())

    await act(() => result.current.pick('takePhoto'))

    expect(camera).not.toHaveBeenCalled()
    expect(mockStart).not.toHaveBeenCalled()
    expect(result.current.problem).toBe('cameraDenied')
  })

  it('queues nothing when the shot is thrown away in the camera', async () => {
    camera.mockResolvedValue({ canceled: true, assets: null } as Photos)
    const { result } = await renderHook(() => useDeviceUpload())

    await act(() => result.current.pick('takePhoto'))

    expect(mockStart).not.toHaveBeenCalled()
    expect(result.current.problem).toBeNull()
  })
})
