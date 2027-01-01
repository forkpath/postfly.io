import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EditPassword } from './edit-password'

const state = vi.hoisted(() => ({
  accounts: [] as Array<{ providerId: string }>,
  noPassword: 'You have no password set. Use the <bold>forgot password</bold> flow to set up a new one.'
}))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string) => (key === 'auth:account.password.update.noPassword' ? state.noPassword : key)
  })
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  )
}))
vi.mock('../../../../lib/auth/client', () => ({
  authClient: { useSession: () => ({ data: { user: { id: 'u1' } } }) }
}))
vi.mock('../../../auth/lib/api', () => ({
  auth: {
    queries: { accounts: { getAll: { queryKey: ['accounts'], queryFn: () => Promise.resolve(state.accounts) } } },
    mutations: { password: { change: { mutationFn: () => Promise.resolve() } } }
  }
}))

afterEach(cleanup)

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <EditPassword />
    </QueryClientProvider>
  )
}

describe('password card', () => {
  // An account created through Google or GitHub has no password; the card points to the reset flow.
  it('shows one sentence with its link and no markup when there is no password', async () => {
    state.accounts = [{ providerId: 'google' }]
    renderCard()
    const link = await screen.findByRole('link', { name: 'forgot password' })
    expect(link.getAttribute('href')).toBe('/auth/password/forgot')
    expect(link.parentElement?.textContent).toBe(
      'You have no password set. Use the forgot password flow to set up a new one.'
    )
    expect(screen.getAllByRole('link')).toHaveLength(1)
  })

  it('still reads as a sentence when a translation has no marked words', async () => {
    state.accounts = []
    state.noPassword = 'No password set.'
    renderCard()
    expect(await screen.findByText('No password set.')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('shows the change form instead when the account has a password', async () => {
    state.accounts = [{ providerId: 'credential' }]
    renderCard()
    expect(await screen.findByText('common:newPassword')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })
})
