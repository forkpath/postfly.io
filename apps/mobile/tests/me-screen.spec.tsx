import { render, screen, userEvent, within } from '@testing-library/react-native'

import { MeScreen } from '~/modules/user/me-screen'

const mockNavigate = jest.fn()

// The screen, its groups and its rows are real. Replaced: the visual library's primitives, and the
// four rows that bring their own menus or dialogs (they have their own behaviour and tests).
jest.mock('@libs/ui-native', () => {
  const React = jest.requireActual<typeof import('react')>('react')
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return {
    Text: Native.Text,
    Avatar: Native.View,
    AvatarImage: () => null,
    AvatarFallback: () => null,
    TextClassContext: React.createContext(''),
    Spin: React.Fragment,
    Icons: new Proxy({}, { get: () => Native.View })
  }
})
jest.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))
jest.mock('expo-router', () => ({ router: { navigate: (path: string) => mockNavigate(path) } }))
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { name: 'Postfly', version: '1.2.3' } }
}))
jest.mock('expo-linking', () => ({ openURL: jest.fn() }))
jest.mock('expo-store-review', () => ({ hasAction: jest.fn(), requestReview: jest.fn() }))
jest.mock('expo-updates', () => ({ checkForUpdateAsync: jest.fn(), useUpdates: () => ({ isChecking: false }) }))
jest.mock('~/config/app', () => ({ appConfig: { url: 'https://example.test' } }))
jest.mock('~/lib/auth', () => ({
  authClient: { useSession: () => ({ data: { user: { name: 'Mina Park', email: 'mina@example.test', image: null } } }) }
}))
jest.mock('~/modules/common/styled', () => ({
  ScrollView: jest.requireActual<typeof import('react-native')>('react-native').ScrollView
}))
jest.mock('~/modules/organization/account-switcher', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return { AccountSwitcher: () => <Native.View testID="workspace-switcher" /> }
})
jest.mock('~/modules/user/settings/theme', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return { ThemeSettings: () => <Native.View testID="appearance" /> }
})
jest.mock('~/modules/user/settings/i18n', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return { I18nSettings: () => <Native.View testID="language" /> }
})
jest.mock('~/modules/user/settings/account/logout', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return { Logout: () => <Native.View testID="sign-out" /> }
})

const group = (id: string) => within(screen.getByTestId(`me-group-${id}`))

describe('Me tab (D-063)', () => {
  beforeEach(() => jest.clearAllMocks())

  it('groups what used to sit in the top bar and in Settings by what it is about', async () => {
    await render(<MeScreen />)

    expect(screen.getByTestId('me-profile')).toHaveTextContent(/Mina Park/)
    expect(screen.getByTestId('me-profile')).toHaveTextContent(/mina@example\.test/)

    expect(group('workspace').getByTestId('workspace-switcher')).toBeOnTheScreen()
    expect(group('workspace').getByTestId('me-activity')).toBeOnTheScreen()
    expect(group('workspace').getByTestId('me-members')).toBeOnTheScreen()
    expect(group('workspace').getByTestId('me-billing')).toBeOnTheScreen()

    expect(group('preferences').getByTestId('appearance')).toBeOnTheScreen()
    expect(group('preferences').getByTestId('language')).toBeOnTheScreen()
    expect(group('preferences').getByTestId('me-notifications')).toBeOnTheScreen()

    expect(group('security').getByTestId('me-password')).toBeOnTheScreen()
    expect(group('security').getByTestId('me-two-factor')).toBeOnTheScreen()
    expect(group('security').getByTestId('me-sessions')).toBeOnTheScreen()
    expect(group('security').getByTestId('me-accounts')).toBeOnTheScreen()

    expect(group('about').getByText('privacy')).toBeOnTheScreen()
    expect(screen.getByTestId('me-version')).toHaveTextContent('product:me.version {"version":"1.2.3"}')
  })

  it('keeps signing out on its own, after every group', async () => {
    await render(<MeScreen />)

    const signOut = screen.getByTestId('me-sign-out')
    expect(within(signOut).getByTestId('sign-out')).toBeOnTheScreen()
    for (const id of ['workspace', 'preferences', 'security', 'about']) {
      expect(within(screen.getByTestId(`me-group-${id}`)).queryByTestId('sign-out')).toBeNull()
    }
  })

  it.each([
    ['me-profile', '/dashboard/settings/account'],
    ['me-activity', '/dashboard/activity'],
    ['me-members', '/dashboard/organization/members'],
    ['me-workspace-settings', '/dashboard/organization/settings'],
    ['me-billing', '/dashboard/settings/billing'],
    ['me-notifications', '/dashboard/settings/general/notifications'],
    ['me-password', '/dashboard/settings/account/password'],
    ['me-two-factor', '/dashboard/settings/account/two-factor'],
    ['me-sessions', '/dashboard/settings/account/sessions'],
    ['me-accounts', '/dashboard/settings/account/accounts']
  ])('opens %s at %s', async (row, path) => {
    await render(<MeScreen />)

    await userEvent.setup().press(screen.getByTestId(row))
    expect(mockNavigate).toHaveBeenCalledWith(path)
  })
})
