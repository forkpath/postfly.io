import { act, render, renderHook, screen, userEvent, waitFor } from '@testing-library/react-native'

import NotificationsScreen from '~/app/dashboard/(user)/settings/general/notifications'
import { disablePush, enablePush, pushStatus, pushTarget } from '~/modules/product/push'
import { pushDestination, usePush } from '~/modules/product/use-push'

interface Permission {
  granted: boolean
  canAskAgain: boolean
}

const mockRegister = jest.fn()
const mockRemove = jest.fn()
const mockMarkRead = jest.fn()
const mockRequest = jest.fn()
const mockToken = jest.fn()
const mockChannel = jest.fn()
const mockHandler = jest.fn()
const mockOpenSettings = jest.fn()
let mockPermission: Permission = { granted: false, canAskAgain: true }
let mockResponse: unknown = null
let mockPlatform = 'ios'

// Boundaries: the system's notification module, the phone's language, the server. The module, the
// hooks and the settings screen are real.
jest.mock('expo-notifications', () => ({
  DEFAULT_ACTION_IDENTIFIER: 'default-action',
  AndroidImportance: { DEFAULT: 3 },
  getPermissionsAsync: async () => mockPermission,
  requestPermissionsAsync: () => mockRequest(),
  getExpoPushTokenAsync: (options: unknown) => mockToken(options),
  setNotificationChannelAsync: (...channel: unknown[]) => mockChannel(...channel),
  setNotificationHandler: (handler: unknown) => mockHandler(handler),
  useLastNotificationResponse: () => mockResponse
}))
jest.mock('expo-constants', () => ({ expoConfig: { extra: { eas: { projectId: 'project-1' } } } }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'zh-Hant-TW' }] }))
jest.mock('expo-linking', () => ({ openSettings: () => mockOpenSettings() }))
jest.mock('react-native/Libraries/Utilities/Platform', () => ({
  __esModule: true,
  default: {
    get OS() {
      return mockPlatform
    },
    select: (choices: Record<string, unknown>) => choices[mockPlatform] ?? choices['default']
  }
}))
jest.mock('@libs/api-client', () => ({
  contentRequests: {
    registerPushDevice: (...args: unknown[]) => mockRegister(...args),
    removePushDevice: (...args: unknown[]) => mockRemove(...args),
    markNotificationsRead: (...args: unknown[]) => mockMarkRead(...args)
  }
}))
jest.mock('@libs/common', () => ({ logger: { error: jest.fn(), info: jest.fn() } }))
jest.mock('@libs/ui-native', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return { Button: Native.Pressable, Text: Native.Text }
})
jest.mock('@libs/i18n', () => {
  const t = (key: string) => key
  return { useTranslation: () => ({ t }) }
})
jest.mock('~/lib/api', () => ({ api: { name: 'api' } }))
jest.mock('~/modules/product/product-provider', () => ({ useProduct: () => ({ organizationId: 'org-1' }) }))

const ASSET = '00000000-0000-4000-8000-0000000000b1'
const tapped = (identifier: string, data: unknown, actionIdentifier = 'default-action') => ({
  actionIdentifier,
  notification: { request: { identifier, content: { data } } }
})

beforeEach(async () => {
  // Forget the phone registered by the previous case.
  mockRemove.mockResolvedValue({ registered: false })
  await disablePush()
  jest.clearAllMocks()
  mockPermission = { granted: false, canAskAgain: true }
  mockResponse = null
  mockPlatform = 'ios'
  mockToken.mockResolvedValue({ data: 'ExponentPushToken[phone-1]' })
  mockRegister.mockResolvedValue({ registered: true })
  mockRemove.mockResolvedValue({ registered: false })
  mockMarkRead.mockResolvedValue({ unread: 0 })
  mockRequest.mockImplementation(async () => mockPermission)
})

describe('@m1.4 C-3.3 registering this phone for pushes', () => {
  it('asks once, then tells the server this phone, its platform and its language', async () => {
    mockRequest.mockImplementation(async () => (mockPermission = { granted: true, canAskAgain: true }))

    await expect(enablePush({ ask: true })).resolves.toBe('on')

    expect(mockRequest).toHaveBeenCalledTimes(1)
    expect(mockToken).toHaveBeenCalledWith({ projectId: 'project-1' })
    expect(mockRegister).toHaveBeenCalledWith(
      { name: 'api' },
      { token: 'ExponentPushToken[phone-1]', platform: 'ios', locale: 'zh-Hant-TW' }
    )
    expect(mockChannel).not.toHaveBeenCalled()
    await expect(pushStatus()).resolves.toBe('on')
  })

  it('never prompts on launch: a phone that was not asked yet stays off', async () => {
    await expect(enablePush({ ask: false })).resolves.toBe('off')

    expect(mockRequest).not.toHaveBeenCalled()
    expect(mockRegister).not.toHaveBeenCalled()
    await expect(pushStatus()).resolves.toBe('off')
  })

  it('registers again on launch, without a prompt, once the person has allowed it', async () => {
    mockPermission = { granted: true, canAskAgain: true }

    await expect(enablePush({ ask: false })).resolves.toBe('on')

    expect(mockRequest).not.toHaveBeenCalled()
    expect(mockRegister).toHaveBeenCalledTimes(1)
  })

  it('reports a refusal as blocked: only the phone settings can turn it on', async () => {
    mockRequest.mockImplementation(async () => (mockPermission = { granted: false, canAskAgain: false }))

    await expect(enablePush({ ask: true })).resolves.toBe('blocked')
    await expect(enablePush({ ask: true })).resolves.toBe('blocked')

    expect(mockRequest).toHaveBeenCalledTimes(1)
    expect(mockRegister).not.toHaveBeenCalled()
    await expect(pushStatus()).resolves.toBe('blocked')
  })

  it('creates the notification channel first on Android', async () => {
    mockPlatform = 'android'
    mockPermission = { granted: true, canAskAgain: true }

    await expect(enablePush({ ask: false })).resolves.toBe('on')

    expect(mockChannel).toHaveBeenCalledWith('default', { name: 'Postfly', importance: 3 })
    expect(mockRegister).toHaveBeenCalledWith({ name: 'api' }, expect.objectContaining({ platform: 'android' }))
  })

  it('is unavailable, not broken, on a device without a push address or when the server is unreachable', async () => {
    mockPermission = { granted: true, canAskAgain: true }
    mockToken.mockRejectedValueOnce(new Error('no APNs environment'))
    await expect(enablePush({ ask: false })).resolves.toBe('unavailable')
    expect(mockRegister).not.toHaveBeenCalled()

    mockRegister.mockRejectedValueOnce(new Error('offline'))
    await expect(enablePush({ ask: false })).resolves.toBe('unavailable')
    await expect(pushStatus()).resolves.toBe('unavailable')
  })

  it('removes this phone from the server on sign-out, once, and does not block sign-out on failure', async () => {
    mockPermission = { granted: true, canAskAgain: true }
    await enablePush({ ask: false })
    mockRemove.mockRejectedValueOnce(new Error('offline'))

    await expect(disablePush()).resolves.toBeUndefined()
    await disablePush()

    expect(mockRemove).toHaveBeenCalledTimes(1)
    expect(mockRemove).toHaveBeenCalledWith({ name: 'api' }, 'ExponentPushToken[phone-1]')
  })

  it('does nothing on sign-out for a phone that was never registered', async () => {
    await disablePush()
    expect(mockRemove).not.toHaveBeenCalled()
  })
})

describe('@m1.4 C-3.3 opening a push', () => {
  it('reads only text fields from what the server put in the push', () => {
    expect(
      pushTarget({ notificationId: 'n-1', organizationId: 'org-1', assetId: ASSET, kind: 'job.succeeded' })
    ).toEqual({
      notificationId: 'n-1',
      organizationId: 'org-1',
      assetId: ASSET,
      kind: 'job.succeeded'
    })
    expect(pushTarget({ assetId: 7, kind: '' })).toEqual({})
    expect(pushTarget(null)).toEqual({})
    expect(pushTarget('text')).toEqual({})
  })

  it('opens the asset of a finished job in this workspace, and the Library otherwise', () => {
    const done = { kind: 'job.succeeded', assetId: ASSET, organizationId: 'org-1' }
    expect(pushDestination(done, 'org-1')).toBe(`/dashboard/asset/${ASSET}`)
    expect(pushDestination(done, 'org-2')).toBe('/dashboard/library')
    expect(pushDestination({ ...done, kind: 'job.failed' }, 'org-1')).toBe('/dashboard/activity')
    expect(pushDestination({ ...done, kind: 'job.failed' }, 'org-2')).toBe('/dashboard/library')
    expect(pushDestination({ kind: 'job.succeeded', organizationId: 'org-1' }, 'org-1')).toBe('/dashboard/library')
    expect(pushDestination({}, 'org-1')).toBe('/dashboard/library')
  })

  it('takes the person to the asset once and marks the notification read', async () => {
    mockResponse = tapped('push-a', {
      notificationId: 'n-1',
      organizationId: 'org-1',
      assetId: ASSET,
      kind: 'job.succeeded'
    })
    const open = jest.fn()

    const first = await renderHook(() => usePush(open))
    await waitFor(() => expect(open).toHaveBeenCalledWith(`/dashboard/asset/${ASSET}`))
    expect(mockMarkRead).toHaveBeenCalledWith({ name: 'api' }, { organizationId: 'org-1', ids: ['n-1'] })
    // Pushes show as a banner while the app is open.
    expect(mockHandler).toHaveBeenCalledTimes(1)

    // Signing in again mounts the signed-in pages afresh: the same push must not navigate twice.
    await first.unmount()
    await renderHook(() => usePush(open))
    expect(open).toHaveBeenCalledTimes(1)
    expect(mockMarkRead).toHaveBeenCalledTimes(1)
  })

  it('ignores a push that was dismissed instead of tapped', async () => {
    mockResponse = tapped('push-b', { kind: 'job.succeeded', assetId: ASSET, organizationId: 'org-1' }, 'dismissed')
    const open = jest.fn()

    await renderHook(() => usePush(open))

    expect(open).not.toHaveBeenCalled()
    expect(mockMarkRead).not.toHaveBeenCalled()
  })

  it('opens Activity for a failed job, and still navigates when marking read fails', async () => {
    mockResponse = tapped('push-c', { notificationId: 'n-3', organizationId: 'org-1', kind: 'job.failed' })
    mockMarkRead.mockRejectedValueOnce(new Error('offline'))
    const open = jest.fn()

    await renderHook(() => usePush(open))

    await waitFor(() => expect(open).toHaveBeenCalledWith('/dashboard/activity'))
  })
})

describe('@m1.4 C-3.3 the notifications setting', () => {
  it('offers to turn pushes on, and shows them on after the person allows it', async () => {
    mockRequest.mockImplementation(async () => (mockPermission = { granted: true, canAskAgain: true }))
    await render(<NotificationsScreen />)
    const user = userEvent.setup()

    await user.press(await screen.findByTestId('push-turn-on'))

    expect(await screen.findByTestId('push-status-on')).toBeOnTheScreen()
    expect(screen.queryByTestId('push-turn-on')).toBeNull()
    expect(mockRegister).toHaveBeenCalledTimes(1)
  })

  it('sends a person who refused to the phone settings', async () => {
    mockPermission = { granted: false, canAskAgain: false }
    await render(<NotificationsScreen />)
    const user = userEvent.setup()

    await user.press(await screen.findByTestId('push-open-settings'))

    expect(mockOpenSettings).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('push-turn-on')).toBeNull()
  })

  it('registers a phone that is allowed but was not registered yet when the page opens', async () => {
    mockPermission = { granted: true, canAskAgain: true }
    await render(<NotificationsScreen />)

    expect(await screen.findByTestId('push-status-on')).toBeOnTheScreen()
    await act(async () => undefined)
    expect(mockRequest).not.toHaveBeenCalled()
  })
})
