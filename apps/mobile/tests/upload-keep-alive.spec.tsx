import type { UploadItem } from '@libs/api-client'

import { renderHook } from '@testing-library/react-native'

import { keepAliveState, useUploadKeepAlive } from '~/modules/product/upload-keep-alive'

// Boundary: the Android native module that owns the foreground service.
const mockShow = jest.fn(() => true)
const mockHide = jest.fn()
jest.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    show: (...shown: unknown[]) => mockShow(...(shown as [])),
    hide: () => mockHide()
  })
}))
jest.mock('@libs/i18n', () => {
  const t = (key: string, values?: { count?: number }) => (values?.count === undefined ? key : `${key}:${values.count}`)
  return { useTranslation: () => ({ t }) }
})

const item = (state: UploadItem['state'], percent = 0, key = `${state}-${percent}`): UploadItem => ({
  key,
  name: `${key}.mov`,
  state,
  percent
})

beforeEach(() => jest.clearAllMocks())

describe('@m1.4 C-2.3 what the upload notification shows', () => {
  it('counts files still going and averages their progress', () => {
    expect(keepAliveState([item('uploading', 50), item('queued', 0), item('waiting', 25), item('done', 100)])).toEqual({
      count: 3,
      percent: 25
    })
  })

  it('shows nothing once every file has ended', () => {
    expect(keepAliveState([])).toBeNull()
    expect(keepAliveState([item('done', 100), item('failed', 40), item('rejected')])).toBeNull()
  })
})

describe('@m1.4 C-2.3 keeping the app alive while files upload', () => {
  it('shows the notification while files upload, follows their progress and removes it when they end', async () => {
    const { rerender } = await renderHook(({ items }: { items: UploadItem[] }) => useUploadKeepAlive(items), {
      initialProps: { items: [item('uploading', 10, 'a'), item('queued', 0, 'b')] }
    })
    expect(mockShow).toHaveBeenLastCalledWith('upload.keepAlive.channel', 'upload.keepAlive.title:2', '5%', 5)

    await rerender({ items: [item('uploading', 60, 'a'), item('queued', 0, 'b')] })
    expect(mockShow).toHaveBeenLastCalledWith('upload.keepAlive.channel', 'upload.keepAlive.title:2', '30%', 30)

    await rerender({ items: [item('done', 100, 'a'), item('uploading', 40, 'b')] })
    expect(mockShow).toHaveBeenLastCalledWith('upload.keepAlive.channel', 'upload.keepAlive.title:1', '40%', 40)

    mockHide.mockClear()
    await rerender({ items: [item('done', 100, 'a'), item('done', 100, 'b')] })
    expect(mockHide).toHaveBeenCalledTimes(1)
  })

  it('does not touch the notification again when nothing it shows has changed', async () => {
    const { rerender } = await renderHook(({ items }: { items: UploadItem[] }) => useUploadKeepAlive(items), {
      initialProps: { items: [item('uploading', 10, 'a')] }
    })
    expect(mockShow).toHaveBeenCalledTimes(1)

    await rerender({ items: [item('uploading', 10, 'a'), item('done', 100, 'b')] })
    expect(mockShow).toHaveBeenCalledTimes(1)
  })

  it('removes the notification when the signed-in screens go away mid-upload', async () => {
    const { unmount } = await renderHook(() => useUploadKeepAlive([item('uploading', 10)]))
    mockHide.mockClear()

    await unmount()

    expect(mockHide).toHaveBeenCalledTimes(1)
  })
})
