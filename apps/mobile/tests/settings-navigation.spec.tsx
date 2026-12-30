import { router, Stack, usePathname } from 'expo-router'
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library'
import { Pressable, Text } from 'react-native'

import UserLayout from '~/app/dashboard/(user)/_layout'
import OrganizationLayout from '~/app/dashboard/organization/_layout'
import SettingsLayout from '~/app/dashboard/settings/_layout'
import AccountLayout from '~/app/dashboard/settings/account/_layout'
import GeneralLayout from '~/app/dashboard/settings/general/_layout'
import { pathsConfig } from '~/config/paths'

// Real: the router, the tab layout and every settings / workspace layout, with their back buttons.
// Replaced: the pages themselves (a label each) and the visual pieces of the headers.
jest.mock('@libs/ui-native', () => ({ Icons: new Proxy({}, { get: () => () => null }) }))
jest.mock('@libs/ui-core', () => ({ cn: () => '' }))
jest.mock('@libs/common', () => ({ capitalize: (value: string) => value }))
jest.mock('@libs/i18n', () => ({
  isKey: () => true,
  useTranslation: () => ({ t: (key: string) => key, i18n: {} })
}))
jest.mock('~/modules/common/layout/scaffold', () => ({ TabHeader: () => null }))
jest.mock('~/modules/common/styled', () => ({ TabBarLabel: () => null }))
jest.mock('~/modules/product/library-upload-button', () => ({ LibraryUploadButton: () => null }))
jest.mock('~/modules/common/layout/header', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return {
    BaseHeader: ({ title, onBack }: { title?: string; onBack?: () => void }) => (
      <Native.Pressable testID="navigation-back" onPress={onBack}>
        <Native.Text testID="header-title">{title}</Native.Text>
      </Native.Pressable>
    )
  }
})

const page = (name: string) => () => <Text>{`page:${name}`}</Text>
const Path = () => <Text testID="path">{usePathname()}</Text>
const Root = () => (
  <>
    <Path />
    <Stack screenOptions={{ headerShown: false }} />
  </>
)
const { user, organization } = pathsConfig.dashboard
const Profile = () => (
  <Pressable testID="profile-name" onPress={() => router.navigate(user.settings.account.name)}>
    <Text>page:profile</Text>
  </Pressable>
)
const WorkspaceSettings = () => (
  <Pressable testID="workspace-name" onPress={() => router.navigate(organization.settings.name)}>
    <Text>page:workspace-settings</Text>
  </Pressable>
)

const routes = {
  _layout: Root,
  index: page('root'),
  'dashboard/_layout': () => <Stack screenOptions={{ headerShown: false }} />,
  'dashboard/(user)/_layout': UserLayout,
  'dashboard/(user)/index': page('radar'),
  'dashboard/(user)/library': page('library'),
  'dashboard/(user)/capture': page('capture'),
  'dashboard/(user)/publish': page('publish'),
  'dashboard/(user)/me': page('me'),
  'dashboard/settings/_layout': SettingsLayout,
  'dashboard/settings/billing': page('billing'),
  'dashboard/settings/general/_layout': GeneralLayout,
  'dashboard/settings/general/notifications': page('notifications'),
  'dashboard/settings/account/_layout': AccountLayout,
  'dashboard/settings/account/index': Profile,
  'dashboard/settings/account/name': page('name'),
  'dashboard/settings/account/email': page('email'),
  'dashboard/settings/account/password': page('password'),
  'dashboard/settings/account/two-factor': page('two-factor'),
  'dashboard/settings/account/sessions': page('sessions'),
  'dashboard/settings/account/accounts': page('accounts'),
  'dashboard/organization/_layout': OrganizationLayout,
  'dashboard/organization/index': page('organization'),
  'dashboard/organization/members': page('members'),
  'dashboard/organization/settings/index': WorkspaceSettings,
  'dashboard/organization/settings/name': page('workspace-name')
}

const path = () => screen.getByTestId('path').props.children as string
const open = (href: string) => act(async () => router.navigate(href))
const back = () => {
  const buttons = screen.getAllByTestId('navigation-back')
  return fireEvent.press(buttons[buttons.length - 1] as never)
}

describe('pages opened from Me (D-068)', () => {
  it.each([
    ['the profile', user.settings.account.index, 'profile'],
    ['the password page', user.settings.account.password, 'password'],
    ['two-step verification', user.settings.account.twoFactor, 'two-factor'],
    ['signed-in devices', user.settings.account.sessions, 'sessions'],
    ['connected accounts', user.settings.account.accounts, 'accounts'],
    ['notifications', user.settings.general.notifications, 'notifications'],
    ['billing', user.settings.billing, 'billing'],
    ['workspace settings', organization.settings.index, 'workspace-settings'],
    ['members', organization.members, 'members']
  ])('opens %s itself, not the first tab, and its back button returns to Me', async (_name, href, label) => {
    await renderRouter(routes, { initialUrl: user.me })
    expect(screen.getByText('page:me')).toBeOnTheScreen()

    await open(href)
    expect(path()).toBe(href)
    expect(screen.getByText(`page:${label}`)).toBeOnTheScreen()

    await back()
    expect(path()).toBe(user.me)
    expect(screen.getByText('page:me')).toBeOnTheScreen()
  })

  it('walks back one page at a time: name, profile, Me', async () => {
    await renderRouter(routes, { initialUrl: user.me })
    await open(user.settings.account.index)
    await fireEvent.press(screen.getByTestId('profile-name'))
    expect(path()).toBe(user.settings.account.name)

    await back()
    expect(path()).toBe(user.settings.account.index)
    await back()
    expect(path()).toBe(user.me)
  })

  it('walks back from the workspace name to workspace settings, then to Me', async () => {
    await renderRouter(routes, { initialUrl: user.me })
    await open(organization.settings.index)
    await fireEvent.press(screen.getByTestId('workspace-name'))
    expect(path()).toBe(organization.settings.name)

    await back()
    expect(path()).toBe(organization.settings.index)
    await back()
    expect(path()).toBe(user.me)
  })

  it.each([
    ['a settings page', user.settings.account.password, 'password'],
    ['workspace settings', organization.settings.index, 'workspace-settings']
  ])('gives %s opened directly a way back: Me', async (_name, href, label) => {
    await renderRouter(routes, { initialUrl: href })
    expect(screen.getByText(`page:${label}`)).toBeOnTheScreen()

    await back()
    expect(path()).toBe(user.me)
  })
})
