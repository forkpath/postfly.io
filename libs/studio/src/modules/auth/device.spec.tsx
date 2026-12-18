import type { ReactNode } from 'react'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DeviceApprovalPage } from './device'

const server = vi.hoisted(() => ({ fetch: vi.fn() }))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))
vi.mock('../../lib/auth/client', () => ({
  authClient: {
    $fetch: server.fetch,
    useSession: () => ({ data: { user: { email: 'mina@example.test' } } })
  }
}))

const CODE = 'ABCD2345'

function page(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>)
}
function answerReview(answer: unknown) {
  server.fetch.mockImplementation(async (path: string) => {
    if (path !== '/device') return { success: true }
    if (answer instanceof Error) throw answer
    return answer
  })
}

describe('@m1.3 C-1.6 extension sign-in approval page', () => {
  beforeEach(() => {
    server.fetch.mockReset()
  })
  afterEach(cleanup)

  it('shows the code and the account, and approves', async () => {
    answerReview({ status: 'pending', client_id: 'postfly-extension', user_code: CODE })
    page(<DeviceApprovalPage userCode={CODE} />)

    expect(screen.getByRole('status').textContent).toBe('device.checking')
    expect((await screen.findByTestId('device-code')).textContent).toBe(CODE)
    expect(screen.getByText('device.account {"email":"mina@example.test"}')).toBeTruthy()
    expect(server.fetch).toHaveBeenCalledWith('/device', { method: 'GET', query: { user_code: CODE }, throw: true })

    fireEvent.click(screen.getByTestId('device-approve'))

    expect(await screen.findByTestId('device-approved')).toBeTruthy()
    expect(server.fetch).toHaveBeenCalledWith('/device/approve', {
      method: 'POST',
      body: { userCode: CODE },
      throw: true
    })
  })

  it('denies', async () => {
    answerReview({ status: 'pending', client_id: 'postfly-extension' })
    page(<DeviceApprovalPage userCode={CODE} />)

    fireEvent.click(await screen.findByTestId('device-deny'))

    expect(await screen.findByTestId('device-denied')).toBeTruthy()
    expect(server.fetch).toHaveBeenCalledWith('/device/deny', { method: 'POST', body: { userCode: CODE }, throw: true })
  })

  it('keeps the buttons and says so when the answer does not go through', async () => {
    server.fetch.mockImplementation(async (path: string) => {
      if (path === '/device') return { status: 'pending', client_id: 'postfly-extension' }
      throw new Error('offline')
    })
    page(<DeviceApprovalPage userCode={CODE} />)

    fireEvent.click(await screen.findByTestId('device-approve'))

    expect((await screen.findByRole('alert')).textContent).toBe('device.failed')
    expect(screen.getByTestId('device-approve')).toBeTruthy()
  })

  it.each([
    ['an unknown or expired code', new Error('expired_token')],
    ['a code somebody else opened first', { status: 'pending' }],
    ['an answer it cannot read', { status: 'weird' }]
  ])('treats %s as no longer valid and offers no buttons', async (_, answer) => {
    answerReview(answer)
    page(<DeviceApprovalPage userCode={CODE} />)

    expect(await screen.findByTestId('device-invalid')).toBeTruthy()
    expect(screen.queryByTestId('device-approve')).toBeNull()
  })

  it.each(['approved', 'denied'] as const)('shows a code that was already %s without asking again', async status => {
    answerReview({ status, client_id: 'postfly-extension' })
    page(<DeviceApprovalPage userCode={CODE} />)

    expect(await screen.findByTestId(`device-${status}`)).toBeTruthy()
    expect(screen.queryByTestId('device-approve')).toBeNull()
  })
})
