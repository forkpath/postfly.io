import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { PopupContent } from '~/modules/capture/popup-home'

// The logo is an SVG asset that only the extension build turns into a component.
vi.mock('@libs/ui-web', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/ui-web')>()),
  Icons: { Logo: () => null, LayoutGrid: () => null }
}))

const webUrl = 'https://app.example.test'

describe('extension popup', () => {
  it('sends signed-out visitors to the web sign-in page', () => {
    render(<PopupContent status="signedOut" webUrl={webUrl} />)

    expect(screen.getByTestId('popup-sign-in').getAttribute('href')).toBe(`${webUrl}/auth/login`)
    expect(screen.queryByTestId('popup-recent-empty')).toBeNull()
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
})
