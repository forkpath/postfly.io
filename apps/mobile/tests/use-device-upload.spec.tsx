import { act, renderHook } from '@testing-library/react-native'
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'

import { PICKABLE_FILE_TYPES, useDeviceUpload } from '~/modules/product/use-device-upload'

const mockStart = jest.fn()

// Boundaries: the two system pickers, the native file module and the queue that receives the files.
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn()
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

type Granted = Awaited<ReturnType<typeof ImagePicker.requestMediaLibraryPermissionsAsync>>
type Photos = Awaited<ReturnType<typeof ImagePicker.launchImageLibraryAsync>>
type Files = Awaited<ReturnType<typeof DocumentPicker.getDocumentAsync>>

beforeEach(() => {
  jest.clearAllMocks()
  permission.mockResolvedValue({ granted: true } as Granted)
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
