import type { SharePayload } from 'expo-sharing'

import { render, renderHook, screen, userEvent, waitFor } from '@testing-library/react-native'

import { ShareScreen } from '~/modules/product/share-screen'
import { noteName, usePendingShare } from '~/modules/product/use-share-intake'

const mockStart = jest.fn()
const mockReplace = jest.fn()
const mockIngestUrl = jest.fn()
const mockClear = jest.fn()
const mockEnablePush = jest.fn()
const mockWritten: Array<{ uri: string; text: string }> = []
let mockShared: SharePayload[] = []
let mockProjects: Array<{ id: string; name: string }> = []

// Boundaries: what the system hands over, the server, the native file module, the upload queue and
// navigation. The screen, the hook and the sorting are real.
jest.mock('expo-sharing', () => ({
  getSharedPayloads: () => mockShared,
  clearSharedPayloads: () => {
    mockClear()
    mockShared = []
  }
}))
jest.mock('expo-crypto', () => {
  let sequence = 0
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}` }
})
jest.mock('expo-file-system', () => ({
  UploadType: { BINARY_CONTENT: 0 },
  Paths: { cache: 'file:///cache' },
  File: class {
    size = 512
    uri: string
    constructor(...parts: string[]) {
      this.uri = parts.join('/')
    }
    create = jest.fn()
    writeSync(text: string) {
      mockWritten.push({ uri: this.uri, text })
    }
  }
}))
jest.mock('expo-router', () => ({ router: { replace: (path: string) => mockReplace(path) } }))
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: { items: mockProjects } }) }))
jest.mock('@libs/api-client', () => ({
  contentQueries: { projects: () => ({}) },
  contentRequests: { ingestUrl: (...args: unknown[]) => mockIngestUrl(...args) }
}))
jest.mock('@libs/common', () => ({ logger: { error: jest.fn() } }))
jest.mock('@libs/ui-native', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  const Nothing = () => null
  return { Button: Native.Pressable, Text: Native.Text, Icons: { Globe2: Nothing, FileText: Nothing, Pencil: Nothing } }
})
jest.mock('@libs/i18n', () => {
  const t = (key: string, options?: { count?: number }) => (options?.count ? `${key} ${options.count}` : key)
  return { useTranslation: () => ({ t }) }
})
jest.mock('~/lib/api', () => ({ api: { name: 'api' } }))
jest.mock('~/modules/common/layout/header', () => ({ BaseHeader: () => null }))
jest.mock('~/modules/common/styled', () => ({
  ScrollView: jest.requireActual<typeof import('react-native')>('react-native').ScrollView
}))
jest.mock('~/modules/product/push', () => ({ enablePush: (options: unknown) => mockEnablePush(options) }))
jest.mock('~/modules/product/product-provider', () => ({
  useProduct: () => ({ organizationId: 'org-1', uploads: { start: mockStart } })
}))

const PROJECT = '00000000-0000-4000-8000-0000000000a1'
const LINK: SharePayload = { shareType: 'text', value: 'Harbor at dawn https://blog.example.com/posts/harbor' }
const PHOTO: SharePayload = { shareType: 'image', value: 'file:///group/IMG_1.jpg', mimeType: 'image/jpeg' }

async function open(shared: SharePayload[]) {
  mockShared = shared
  await render(<ShareScreen />)
  return userEvent.setup()
}

beforeEach(() => {
  jest.clearAllMocks()
  mockWritten.length = 0
  mockProjects = [{ id: PROJECT, name: 'Talks' }]
  mockIngestUrl.mockResolvedValue({ jobId: 'job' })
})

describe('@m1.4 C-3.1 C-3.2 C-3.3 saving what another app shared', () => {
  it('saves a shared link in one tap: the server collects it, and the app returns to the Library', async () => {
    const user = await open([LINK])
    expect(screen.getByText('Harbor at dawn')).toBeOnTheScreen()
    expect(screen.getByText('https://blog.example.com/posts/harbor')).toBeOnTheScreen()

    await user.press(screen.getByTestId('share-save'))

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard/library'))
    expect(mockIngestUrl).toHaveBeenCalledTimes(1)
    expect(mockIngestUrl).toHaveBeenCalledWith(
      { name: 'api' },
      {
        organizationId: 'org-1',
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        url: 'https://blog.example.com/posts/harbor',
        sourceTitle: 'Harbor at dawn'
      }
    )
    expect(mockStart).not.toHaveBeenCalled()
    // The share is taken off the system's hands, so it is not offered again.
    expect(mockClear).toHaveBeenCalledTimes(1)
    // The link is worked on in the background: this is when the phone asks to send notifications.
    expect(mockEnablePush).toHaveBeenCalledWith({ ask: true })
  })

  it('queues shared files and a note for upload under the chosen project, in two taps', async () => {
    const user = await open([PHOTO, { shareType: 'text', value: 'Remember the tide tables.' }])

    await user.press(screen.getByTestId(`share-project-${PROJECT}`))
    await user.press(screen.getByTestId('share-save'))

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard/library'))
    expect(mockIngestUrl).not.toHaveBeenCalled()
    // Files upload while the app is in view: nothing to be notified about, so no permission prompt.
    expect(mockEnablePush).not.toHaveBeenCalled()
    expect(mockStart).toHaveBeenCalledTimes(1)
    const [candidates, destination] = mockStart.mock.calls[0] ?? []
    expect(destination).toEqual({ projectId: PROJECT })
    expect(candidates).toMatchObject([
      { name: 'IMG_1.jpg', mime: 'image/jpeg', source: 'share', local: { uri: 'file:///group/IMG_1.jpg' } },
      { mime: 'text/plain', source: 'share', size: 512 }
    ])
    expect(candidates[1].name).toMatch(/^note-\d{8}-\d{6}\.txt$/)
    expect(mockWritten).toEqual([{ uri: `file:///cache/${candidates[1].name}`, text: 'Remember the tide tables.' }])
  })

  it('files a link under the chosen project too', async () => {
    const user = await open([LINK])

    await user.press(screen.getByTestId(`share-project-${PROJECT}`))
    await user.press(screen.getByTestId('share-save'))

    await waitFor(() => expect(mockReplace).toHaveBeenCalled())
    expect(mockIngestUrl.mock.calls[0]?.[1]).toMatchObject({ projectId: PROJECT })
  })

  it('keeps everything when the server cannot be reached, and retries the link under the same id', async () => {
    mockIngestUrl.mockRejectedValueOnce(new Error('offline'))
    const user = await open([LINK, PHOTO])

    await user.press(screen.getByTestId('share-save'))

    await waitFor(() => expect(screen.getByTestId('share-failed')).toBeOnTheScreen())
    expect(mockStart).not.toHaveBeenCalled()
    expect(mockClear).not.toHaveBeenCalled()
    expect(mockReplace).not.toHaveBeenCalled()

    await user.press(screen.getByTestId('share-save'))

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard/library'))
    expect(mockIngestUrl).toHaveBeenCalledTimes(2)
    expect(mockIngestUrl.mock.calls[1]?.[1].id).toBe(mockIngestUrl.mock.calls[0]?.[1].id)
    expect(mockStart).toHaveBeenCalledTimes(1)
  })

  it('throws the share away on cancel', async () => {
    const user = await open([PHOTO])

    await user.press(screen.getByTestId('share-cancel'))

    expect(mockClear).toHaveBeenCalledTimes(1)
    expect(mockStart).not.toHaveBeenCalled()
    expect(mockReplace).toHaveBeenCalledWith('/dashboard/library')
  })

  it('says so when there is nothing to save', async () => {
    await open([])
    expect(screen.getByTestId('share-empty')).toBeOnTheScreen()
    expect(screen.queryByTestId('share-save')).toBeNull()
  })

  it('offers no project choice in a workspace without projects', async () => {
    mockProjects = []
    await open([PHOTO])
    expect(screen.getByTestId('share-save')).toBeOnTheScreen()
    expect(screen.queryByTestId('share-project-none')).toBeNull()
  })

  it('names notes after the moment they were saved', () => {
    const at = new Date(2026, 11, 20, 6, 7, 8)
    expect(noteName(at, 0)).toBe('note-20261220-060708.txt')
    expect(noteName(at, 1)).toBe('note-20261220-060708-2.txt')
  })
})

describe('@m1.4 C-3.1 a share that was not saved yet', () => {
  it('takes a person who signs in after sharing to the save page, once', async () => {
    mockShared = [PHOTO]
    const openShare = jest.fn()
    const { rerender } = await renderHook(
      ({ pathname }: { pathname: string }) => usePendingShare(pathname, openShare),
      {
        initialProps: { pathname: '/dashboard' }
      }
    )
    expect(openShare).toHaveBeenCalledTimes(1)

    await rerender({ pathname: '/dashboard/library' })
    expect(openShare).toHaveBeenCalledTimes(1)
  })

  it('does nothing when nothing is waiting, or when the save page is already open', async () => {
    const openShare = jest.fn()
    mockShared = []
    await renderHook(() => usePendingShare('/dashboard', openShare))
    mockShared = [PHOTO]
    await renderHook(() => usePendingShare('/dashboard/share', openShare))

    expect(openShare).not.toHaveBeenCalled()
  })
})
