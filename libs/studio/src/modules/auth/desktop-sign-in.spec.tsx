import type { ReactNode } from 'react'
import type { DesktopSignInRequest } from '@libs/auth-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { parseDesktopCallbackUrl } from '@libs/auth-contract'

import { DesktopSignInPage } from './desktop-sign-in'

const server = vi.hoisted(() => ({
  fetch: vi.fn(),
  social: vi.fn(),
  session: { data: null as { user?: { email?: string } } | null, isPending: false }
}))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))
vi.mock('../../lib/auth/client', () => ({
  authClient: {
    $fetch: server.fetch,
    useSession: () => server.session,
    signIn: { social: server.social }
  }
}))

const STATE = 's'.repeat(43)
const CHALLENGE = 'c'.repeat(43)
const CODE = 'a1B2'.repeat(8)
const REQUEST: DesktopSignInRequest = { state: STATE, codeChallenge: CHALLENGE }
const BACK = `/auth/desktop?state=${STATE}&code_challenge=${CHALLENGE}`

function page(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>)
}

describe('@m1.1 desktop sign-in page in the browser', () => {
  beforeEach(() => {
    server.fetch.mockReset()
    server.social.mockReset()
    server.social.mockResolvedValue({ data: {} })
    server.session = { data: { user: { email: 'mina@example.test' } }, isPending: false }
  })
  afterEach(cleanup)

  it('shows the account and hands the desktop app a code bound to its attempt', async () => {
    server.fetch.mockResolvedValue({ electron_authorization_code: CODE, url: null, redirect: false })
    const open = vi.fn()
    page(<DesktopSignInPage request={REQUEST} open={open} />)

    expect(screen.getByText('desktop.account {"email":"mina@example.test"}')).toBeTruthy()
    expect(server.fetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('desktop-continue'))

    expect(await screen.findByTestId('desktop-handed')).toBeTruthy()
    expect(server.fetch).toHaveBeenCalledWith('/electron/transfer-user', {
      method: 'POST',
      query: { client_id: 'postfly-desktop', state: STATE, code_challenge: CHALLENGE },
      body: {},
      throw: true
    })
    expect(open).toHaveBeenCalledTimes(1)
    const link = open.mock.calls[0]?.[0] as string
    expect(parseDesktopCallbackUrl(link)).toEqual({ code: CODE, state: STATE })
    expect(screen.getByTestId('desktop-open-again').getAttribute('href')).toBe(link)
    expect(server.social).not.toHaveBeenCalled()
  })

  it('never asks for a code before the person continues, even with a provider named', () => {
    page(<DesktopSignInPage request={{ ...REQUEST, provider: 'google' }} open={vi.fn()} />)
    expect(screen.getByTestId('desktop-confirm')).toBeTruthy()
    expect(server.fetch).not.toHaveBeenCalled()
    expect(server.social).not.toHaveBeenCalled()
  })

  it('stays on the confirmation with an error when the server refuses', async () => {
    server.fetch.mockRejectedValue(new Error('refused'))
    const open = vi.fn()
    page(<DesktopSignInPage request={REQUEST} open={open} />)
    fireEvent.click(screen.getByTestId('desktop-continue'))

    expect((await screen.findByRole('alert')).textContent).toBe('desktop.failed')
    expect(screen.getByTestId('desktop-continue')).toBeTruthy()
    expect(open).not.toHaveBeenCalled()
  })

  it('refuses an answer that carries no code', async () => {
    server.fetch.mockResolvedValue({ url: null, redirect: false })
    const open = vi.fn()
    page(<DesktopSignInPage request={REQUEST} open={open} />)
    fireEvent.click(screen.getByTestId('desktop-continue'))

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(open).not.toHaveBeenCalled()
  })

  it('signed out with a provider: goes straight to that provider and comes back here', async () => {
    server.session = { data: null, isPending: false }
    page(<DesktopSignInPage request={{ ...REQUEST, provider: 'github' }} open={vi.fn()} />)

    expect(screen.getByRole('status').textContent).toBe('desktop.redirecting {"provider":"github"}')
    await waitFor(() => expect(server.social).toHaveBeenCalledTimes(1))
    expect(server.social).toHaveBeenCalledWith({
      provider: 'github',
      callbackURL: BACK,
      errorCallbackURL: '/auth/error'
    })
    expect(server.fetch).not.toHaveBeenCalled()
  })

  it('signed out with a provider that cannot start: offers the web sign-in instead', async () => {
    server.session = { data: null, isPending: false }
    server.social.mockResolvedValue({ error: { message: 'provider not configured' } })
    page(<DesktopSignInPage request={{ ...REQUEST, provider: 'google' }} open={vi.fn()} />)

    expect((await screen.findByRole('alert')).textContent).toBe('desktop.failed')
    expect(screen.getByTestId('desktop-sign-in-first')).toBeTruthy()
    expect(server.social).toHaveBeenCalledTimes(1)
  })

  it('signed out without a provider: sends the person to the web sign-in and back', () => {
    server.session = { data: null, isPending: false }
    page(<DesktopSignInPage request={REQUEST} open={vi.fn()} />)

    const href = screen.getByTestId('desktop-sign-in-first').getAttribute('href') ?? ''
    expect(href.startsWith('/auth/login?')).toBe(true)
    expect(new URLSearchParams(href.split('?')[1]).get('redirectTo')).toBe(BACK)
    expect(server.social).not.toHaveBeenCalled()
  })

  it('waits for the session before deciding anything', () => {
    server.session = { data: null, isPending: true }
    page(<DesktopSignInPage request={{ ...REQUEST, provider: 'google' }} open={vi.fn()} />)

    expect(screen.getByRole('status').textContent).toBe('desktop.checking')
    expect(server.social).not.toHaveBeenCalled()
  })

  it('says so when the address carries no usable attempt', () => {
    page(<DesktopSignInPage request={null} open={vi.fn()} />)
    expect(screen.getByTestId('desktop-invalid')).toBeTruthy()
    expect(server.fetch).not.toHaveBeenCalled()
    expect(server.social).not.toHaveBeenCalled()
  })
})
