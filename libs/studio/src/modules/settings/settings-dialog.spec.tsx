import type { User } from '@libs/auth-contract'

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { settingsAddress, SettingsProvider, takeSettingsFromAddress, useSettings } from './settings-context'
import { SettingsDialog } from './settings-dialog'
import { strongestRole } from './use-workspace'

const auth = vi.hoisted(() => ({ signOut: vi.fn(), role: 'user' as string }))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en' }
  })
}))
vi.mock('../../lib/auth/client', () => ({ authClient: { signOut: auth.signOut } }))
vi.mock('../../common/components/go-link', () => ({
  GoLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  )
}))
vi.mock('./use-workspace', async importOriginal => ({
  ...(await importOriginal<typeof import('./use-workspace')>()),
  useWorkspace: () => ({ workspace: { name: 'Acme Studio' } })
}))
// Each page has its own tests or is made of cards that do; here only which page shows matters.
vi.mock('./profile-pane', () => ({ ProfilePane: () => <div>pane:profile</div> }))
vi.mock('./preferences-pane', () => ({ PreferencesPane: () => <div>pane:preferences</div> }))
vi.mock('./security-pane', () => ({
  SecurityPane: ({ platform }: { platform: string }) => <div>pane:security:{platform}</div>
}))
vi.mock('./workspace-general-pane', () => ({ WorkspaceGeneralPane: () => <div>pane:workspace</div> }))
vi.mock('./workspace-members-pane', () => ({ WorkspaceMembersPane: () => <div>pane:members</div> }))
vi.mock('./billing-pane', () => ({ BillingPane: () => <div>pane:billing</div> }))
vi.mock('./about-pane', () => ({
  AboutPane: ({ version }: { version?: React.ReactNode }) => <div>pane:about:{version ?? 'web'}</div>
}))

const user = (role = 'user') =>
  ({ id: 'u1', name: 'Mira Chen', email: 'mira@example.com', emailVerified: true, role }) as unknown as User

function Opener() {
  const { open } = useSettings()
  return (
    <>
      <button onClick={() => open()}>open</button>
      <button onClick={() => open('billing')}>open billing</button>
    </>
  )
}

function renderDialog(platform: 'web' | 'desktop' = 'web', role = 'user', version?: string) {
  render(
    <SettingsProvider>
      <Opener />
      <SettingsDialog user={user(role)} platform={platform} aboutVersion={version} />
    </SettingsProvider>
  )
}
const dialog = () => screen.getByTestId('settings-dialog')
const nav = (section: string) => within(dialog()).getByTestId(`settings-nav-${section}`)

beforeEach(() => {
  auth.signOut.mockReset()
  window.history.replaceState(null, '', '/library')
})
afterEach(cleanup)

describe('settings dialog', () => {
  it('stays closed until asked, then opens on Profile over the current page', () => {
    renderDialog()
    expect(screen.queryByTestId('settings-dialog')).toBeNull()
    fireEvent.click(screen.getByText('open'))
    expect(within(dialog()).getByText('pane:profile')).toBeTruthy()
    expect(nav('profile').getAttribute('aria-current')).toBe('page')
    expect(window.location.pathname).toBe('/library')
  })

  it('lists account, workspace and app pages in order and switches between them', () => {
    renderDialog()
    fireEvent.click(screen.getByText('open'))
    const sections = Array.from(dialog().querySelectorAll('[data-testid^="settings-nav-"]')).map(node =>
      node.getAttribute('data-testid')?.replace('settings-nav-', '')
    )
    expect(sections).toEqual(['profile', 'preferences', 'security', 'workspace', 'members', 'billing', 'about'])
    expect(within(dialog()).getByText('product:settings.groups.workspaceNamed {"name":"Acme Studio"}')).toBeTruthy()
    // The last group is named for what it holds, not after the product (D-072).
    expect(within(dialog()).getByText('product:settings.groups.app')).toBeTruthy()
    expect(dialog().querySelector('nav')?.textContent).not.toMatch(/postfly/i)
    for (const section of ['preferences', 'workspace', 'members', 'billing'] as const) {
      fireEvent.click(nav(section))
      expect(within(dialog()).getByText(`pane:${section}`)).toBeTruthy()
      expect(nav(section).getAttribute('aria-current')).toBe('page')
      expect(nav('profile').getAttribute('aria-current')).toBeNull()
    }
    fireEvent.click(nav('security'))
    expect(within(dialog()).getByText('pane:security:web')).toBeTruthy()
    fireEvent.click(nav('about'))
    expect(within(dialog()).getByText('pane:about:web')).toBeTruthy()
  })

  it('shows who is signed in at the foot and signs out from there', () => {
    renderDialog()
    fireEvent.click(screen.getByText('open'))
    expect(within(dialog()).getByText('Mira Chen')).toBeTruthy()
    expect(within(dialog()).getByText('mira@example.com')).toBeTruthy()
    fireEvent.click(within(dialog()).getByTestId('settings-sign-out'))
    expect(auth.signOut).toHaveBeenCalledTimes(1)
  })

  it('closes with Escape and reopens on the page that was asked for', () => {
    renderDialog()
    fireEvent.click(screen.getByText('open'))
    fireEvent.keyDown(dialog(), { key: 'Escape' })
    expect(screen.queryByTestId('settings-dialog')).toBeNull()
    fireEvent.click(screen.getByText('open billing'))
    expect(within(dialog()).getByText('pane:billing')).toBeTruthy()
  })

  it('offers the admin console only to platform admins, and only on the web', () => {
    renderDialog('web', 'user')
    fireEvent.click(screen.getByText('open'))
    expect(within(dialog()).queryByTestId('settings-nav-admin')).toBeNull()
    cleanup()
    renderDialog('web', 'admin')
    fireEvent.click(screen.getByText('open'))
    expect(nav('admin').getAttribute('href')).toBe('/admin')
    cleanup()
    renderDialog('desktop', 'admin')
    fireEvent.click(screen.getByText('open'))
    expect(within(dialog()).queryByTestId('settings-nav-admin')).toBeNull()
  })

  it('leaves the plan page out of the desktop app and falls back to Profile when it is asked for', () => {
    renderDialog('desktop', 'user', '1.4.0')
    fireEvent.click(screen.getByText('open billing'))
    expect(within(dialog()).queryByTestId('settings-nav-billing')).toBeNull()
    expect(within(dialog()).getByText('pane:profile')).toBeTruthy()
    fireEvent.click(nav('security'))
    expect(within(dialog()).getByText('pane:security:desktop')).toBeTruthy()
    fireEvent.click(nav('about'))
    expect(within(dialog()).getByText('pane:about:1.4.0')).toBeTruthy()
  })
})

describe('opening settings from an address', () => {
  it('opens the page named in the address and takes the name off it', async () => {
    window.history.replaceState(null, '', '/home?settings=security&tab=1#top')
    await act(async () => renderDialog())
    expect(within(dialog()).getByText('pane:security:web')).toBeTruthy()
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe('/home?tab=1#top')
  })

  it('opens Profile for a page it does not know and does nothing without the parameter', () => {
    const replaceState = vi.fn()
    expect(takeSettingsFromAddress({ href: 'https://app.test/home?settings=nope' }, { replaceState })).toBe('profile')
    expect(replaceState).toHaveBeenCalledWith(null, '', '/home')
    replaceState.mockReset()
    expect(takeSettingsFromAddress({ href: 'https://app.test/home?q=1' }, { replaceState })).toBeNull()
    expect(replaceState).not.toHaveBeenCalled()
  })

  it('maps the old account pages onto the dialog', () => {
    expect(settingsAddress('security')).toBe('/home?settings=security')
    expect(settingsAddress('billing')).toBe('/home?settings=billing')
    expect(settingsAddress('profile/extra')).toBe('/home?settings=profile')
    expect(settingsAddress('unknown')).toBe('/home?settings=profile')
    expect(settingsAddress(undefined)).toBe('/home?settings=profile')
  })
})

describe('workspace roles', () => {
  it('goes by the strongest of several roles', () => {
    expect(strongestRole('member,owner')).toBe('owner')
    expect(strongestRole('admin, member')).toBe('admin')
    expect(strongestRole('member')).toBe('member')
    expect(strongestRole(null)).toBe('member')
  })
})
