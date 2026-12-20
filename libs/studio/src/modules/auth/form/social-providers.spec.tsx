import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { BrowserSignIn } from '../methods'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SocialProviders } from './social-providers'

const server = vi.hoisted(() => ({ social: vi.fn() }))

vi.mock('@libs/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@libs/ui-web', () => ({
  Button: ({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button>,
  Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  Icons: { Github: () => null, Google: () => null, Loader2: () => null }
}))
vi.mock('../../../lib/auth/client', () => ({ authClient: { isLastUsedLoginMethod: () => false } }))
vi.mock('../lib/api', () => ({
  auth: { mutations: { signIn: { social: { mutationKey: ['auth', 'signIn', 'social'], mutationFn: server.social } } } }
}))

function setup() {
  let finish: (outcome: 'signed-in' | 'failed') => void = () => undefined
  const unsubscribe = vi.fn()
  const browser: BrowserSignIn = {
    start: vi.fn(async () => true),
    onFinished: vi.fn(callback => {
      finish = callback
      return unsubscribe
    })
  }
  return { browser, unsubscribe, finish: (outcome: 'signed-in' | 'failed') => act(() => finish(outcome)) }
}

function page(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: 0 } } })
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>)
}

describe('@m1.1 Google / GitHub buttons', () => {
  const location = window.location
  beforeEach(() => {
    server.social.mockReset()
    server.social.mockResolvedValue({ data: {} })
    Object.defineProperty(window, 'location', { configurable: true, value: { href: 'app://postfly/index.html' } })
  })
  afterEach(() => {
    cleanup()
    Object.defineProperty(window, 'location', { configurable: true, value: location })
  })

  it('on the web, signs in inside the current window', async () => {
    page(<SocialProviders providers={['google', 'github']} redirectTo="/library" />)
    fireEvent.click(screen.getByRole('button', { name: 'github' }))

    await waitFor(() => expect(server.social).toHaveBeenCalledTimes(1))
    expect(server.social.mock.calls[0]?.[0]).toEqual({
      provider: 'github',
      callbackURL: '/library',
      errorCallbackURL: '/auth/error'
    })
    expect(screen.queryByTestId('browser-sign-in-waiting')).toBeNull()
  })

  it('in the desktop app, hands the sign-in to the browser and waits', async () => {
    const { browser } = setup()
    page(<SocialProviders providers={['google', 'github']} browser={browser} />)
    fireEvent.click(screen.getByRole('button', { name: 'google' }))

    expect(await screen.findByTestId('browser-sign-in-waiting')).toBeTruthy()
    expect(browser.start).toHaveBeenCalledWith('google')
    expect(server.social).not.toHaveBeenCalled()
  })

  it('continues to where the person was going once the browser hands the sign-in over', async () => {
    const { browser, finish } = setup()
    page(<SocialProviders providers={['google']} redirectTo="/library" browser={browser} />)
    fireEvent.click(screen.getByRole('button', { name: 'google' }))
    await screen.findByTestId('browser-sign-in-waiting')

    finish('signed-in')
    expect(window.location.href).toBe('/library')
  })

  it('says so when the sign-in did not complete, and lets the person try again', async () => {
    const { browser, finish } = setup()
    page(<SocialProviders providers={['google']} browser={browser} />)
    fireEvent.click(screen.getByRole('button', { name: 'google' }))
    await screen.findByTestId('browser-sign-in-waiting')

    finish('failed')
    expect(screen.getByRole('alert').textContent).toBe('desktop.app.failed')
    expect(window.location.href).toBe('app://postfly/index.html')

    fireEvent.click(screen.getByRole('button', { name: 'google' }))
    expect(await screen.findByTestId('browser-sign-in-waiting')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(browser.start).toHaveBeenCalledTimes(2)
  })

  it('says so when the browser could not be opened', async () => {
    const { browser } = setup()
    vi.mocked(browser.start).mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('ipc closed'))
    page(<SocialProviders providers={['google']} browser={browser} />)

    fireEvent.click(screen.getByRole('button', { name: 'google' }))
    expect((await screen.findByRole('alert')).textContent).toBe('desktop.app.unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'google' }))
    await waitFor(() => expect(browser.start).toHaveBeenCalledTimes(2))
    expect((await screen.findByRole('alert')).textContent).toBe('desktop.app.unavailable')
  })

  it('stops listening when the page goes away', () => {
    const { browser, unsubscribe } = setup()
    const view = page(<SocialProviders providers={['google']} browser={browser} />)
    expect(browser.onFinished).toHaveBeenCalledTimes(1)
    view.unmount()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })
})
