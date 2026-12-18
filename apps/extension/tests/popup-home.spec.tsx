import type { PendingSignIn } from '~/lib/auth/device-sign-in'

import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { PopupContent, popupStatusOf, tokenWasRevoked } from '~/modules/capture/popup-home'

// The logo is an SVG asset that only the extension build turns into a component.
vi.mock('@libs/ui-web', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/ui-web')>()),
  Icons: { Logo: () => null, LayoutGrid: () => null }
}))

const webUrl = 'https://app.example.test'
const pending: PendingSignIn = {
  deviceCode: 'device-1',
  userCode: 'ABCD2345',
  approvalUrl: `${webUrl}/auth/device/ABCD2345`,
  intervalMs: 2_000,
  expiresAt: Date.now() + 600_000
}
const session = (overrides: Partial<{ isPending: boolean; hasUser: boolean; failed: boolean }> = {}) => ({
  isPending: false,
  hasUser: false,
  failed: false,
  ...overrides
})

describe('@m1.3 C-1.6 extension popup', () => {
  it('starts the sign-in from the popup instead of sending people to the web sign-in page', () => {
    const onSignIn = vi.fn()
    render(<PopupContent status="signedOut" webUrl={webUrl} onSignIn={onSignIn} />)

    fireEvent.click(screen.getByTestId('popup-sign-in'))

    expect(onSignIn).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('popup-sign-in-problem')).toBeNull()
    expect(screen.queryByTestId('popup-recent-empty')).toBeNull()
  })

  it('says why the last sign-in did not work and blocks a second start while one is on its way', () => {
    render(<PopupContent status="signedOut" webUrl={webUrl} problem="denied" starting />)

    expect(screen.getByTestId('popup-sign-in-problem').textContent).toBeTruthy()
    expect(screen.getByTestId('popup-sign-in')).toHaveProperty('disabled', true)
  })

  it('shows the code to compare, a way back to the approval page and a way out while waiting', () => {
    const onCancel = vi.fn()
    render(<PopupContent status="approving" webUrl={webUrl} pending={pending} onCancel={onCancel} />)

    expect(screen.getByTestId('popup-user-code').textContent).toBe('ABCD2345')
    expect(screen.getByTestId('popup-open-approval').getAttribute('href')).toBe(pending.approvalUrl)
    fireEvent.click(screen.getByTestId('popup-cancel-sign-in'))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('popup-sign-in')).toBeNull()
  })

  it('shows the empty recent saves list and a way to the library once signed in', () => {
    render(<PopupContent status="signedIn" webUrl={webUrl} />)

    expect(screen.getByTestId('popup-recent-empty')).toBeTruthy()
    expect(screen.getByTestId('popup-open-library').getAttribute('href')).toBe(`${webUrl}/library`)
    expect(screen.queryByTestId('popup-sign-in')).toBeNull()
  })

  it('shows neither state while the session is still loading', () => {
    render(<PopupContent status="loading" webUrl={webUrl} />)

    expect(screen.getByTestId('popup-loading')).toBeTruthy()
    expect(screen.queryByTestId('popup-sign-in')).toBeNull()
    expect(screen.queryByTestId('popup-recent-empty')).toBeNull()
  })

  it.each([
    ['storage not read yet', { ready: false, token: null, pending: null, session: session() }, 'loading'],
    ['no token', { ready: true, token: null, pending: null, session: session() }, 'signedOut'],
    ['no token, approval pending', { ready: true, token: null, pending, session: session() }, 'approving'],
    [
      'token, server still answering',
      { ready: true, token: 't', pending: null, session: session({ isPending: true }) },
      'loading'
    ],
    [
      'token the server knows',
      { ready: true, token: 't', pending: null, session: session({ hasUser: true }) },
      'signedIn'
    ],
    ['token the server no longer knows', { ready: true, token: 't', pending: null, session: session() }, 'signedOut'],
    [
      'token, server unreachable',
      { ready: true, token: 't', pending: null, session: session({ failed: true }) },
      'signedIn'
    ]
  ] as const)('with %s the popup is %s', (_, state, status) => {
    expect(popupStatusOf(state)).toBe(status)
  })

  it('forgets the token only when the server answered and does not know it', () => {
    const base = { ready: true, token: 't', pending: null }
    expect(tokenWasRevoked({ ...base, session: session() })).toBe(true)
    expect(tokenWasRevoked({ ...base, session: session({ hasUser: true }) })).toBe(false)
    expect(tokenWasRevoked({ ...base, session: session({ failed: true }) })).toBe(false)
    expect(tokenWasRevoked({ ...base, session: session({ isPending: true }) })).toBe(false)
    expect(tokenWasRevoked({ ...base, token: null, session: session() })).toBe(false)
    expect(tokenWasRevoked({ ...base, ready: false, session: session() })).toBe(false)
  })
})
