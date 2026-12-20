import type { Notification } from '@libs/asset-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { NOTIFICATIONS_LIMIT, NOTIFICATIONS_POLL_MS, NotificationsButton, notificationTextKey } from './notifications'

const ORG = 'org-1'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-12-19T10:00:00.000Z'

function notification(n: number, overrides: Partial<Notification> = {}): Notification {
  return {
    id: id(n),
    kind: 'job.succeeded',
    jobId: id(100 + n),
    jobType: 'ingest.web',
    assetId: id(200 + n),
    title: `Harbor ${n}`,
    errorCode: null,
    readAt: null,
    createdAt: now,
    ...overrides
  }
}

const server = vi.hoisted(() => ({
  items: [] as unknown[],
  unread: 0,
  get: vi.fn(),
  post: vi.fn(),
  navigate: vi.fn(),
  send: vi.fn()
}))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en' }
  })
}))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => server.navigate }))
vi.mock('./product-shell', () => ({ useWorkspaceId: () => 'org-1' }))
vi.mock('./activity', async importOriginal => ({
  jobReasonKey: (await importOriginal<typeof import('./activity')>()).jobReasonKey
}))
vi.mock('./library/library-intent', () => ({ useLibraryIntent: () => ({ send: server.send }) }))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))

function renderBell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <NotificationsButton />
    </QueryClientProvider>
  )
}
const button = () => screen.getByTestId('notifications-button')
const badge = () => screen.queryByTestId('notifications-badge')
const row = (n: number) => document.querySelector(`[data-notification="${id(n)}"]`) as HTMLElement
const listRequests = () => server.get.mock.calls.filter(([url]) => url === `/organizations/${ORG}/notifications`)

beforeEach(() => {
  server.items = []
  server.unread = 0
  server.get
    .mockReset()
    .mockImplementation(async () => ({ items: server.items, nextCursor: null, unread: server.unread }))
  server.post.mockReset().mockImplementation(async () => {
    server.unread = 0
    server.items = (server.items as Notification[]).map(item => ({ ...item, readAt: item.readAt ?? now }))
    return { unread: 0 }
  })
  server.navigate.mockReset()
  server.send.mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('@m1.4 D5 notifications on the web', () => {
  it('shows how many are unread on the bell, and nothing when all are read', async () => {
    server.items = [notification(1), notification(2, { readAt: now })]
    server.unread = 1
    renderBell()
    await waitFor(() => expect(badge()?.textContent).toBe('1'))
    expect(button().getAttribute('aria-label')).toBe('product:notifications.unread {"count":1}')
    expect(listRequests()[0]?.[1]).toEqual({ params: { limit: NOTIFICATIONS_LIMIT } })
    cleanup()

    server.items = [notification(2, { readAt: now })]
    server.unread = 0
    renderBell()
    await waitFor(() => expect(listRequests().length).toBe(2))
    expect(badge()).toBeNull()
    expect(button().getAttribute('aria-label')).toBe('product:topbar.notifications')
  })

  it('caps the number on the bell', async () => {
    server.items = [notification(1)]
    server.unread = 12
    renderBell()
    await waitFor(() => expect(badge()?.textContent).toBe('9+'))
  })

  it('marks everything read when the panel opens, and still shows what was new this time', async () => {
    server.items = [notification(1), notification(2, { readAt: now })]
    server.unread = 3
    renderBell()
    await waitFor(() => expect(badge()).not.toBeNull())

    fireEvent.click(button())

    await waitFor(() => expect(server.post).toHaveBeenCalledWith(`/organizations/${ORG}/notifications/read`, {}))
    await waitFor(() => expect(badge()).toBeNull())
    expect(row(1).dataset['new']).toBe('true')
    expect(row(1).textContent).toContain('product:notifications.new')
    expect(row(2).dataset['new']).toBe('false')
    expect(server.post).toHaveBeenCalledTimes(1)
  })

  it('does not call the server on open when nothing is unread', async () => {
    server.items = [notification(2, { readAt: now })]
    renderBell()
    await waitFor(() => expect(listRequests().length).toBe(1))

    fireEvent.click(button())

    await waitFor(() => expect(row(2)).not.toBeNull())
    expect(server.post).not.toHaveBeenCalled()
  })

  it('opens the asset of a finished job in the Library', async () => {
    server.items = [notification(1, { readAt: now })]
    renderBell()
    await waitFor(() => expect(listRequests().length).toBe(1))
    fireEvent.click(button())
    await waitFor(() => expect(row(1)).not.toBeNull())
    expect(row(1).textContent).toContain('Harbor 1')
    expect(row(1).textContent).toContain('product:notifications.succeeded.link')

    fireEvent.click(within(row(1)).getByRole('button'))

    expect(server.send).toHaveBeenCalledWith({ kind: 'asset', assetId: id(201) })
    expect(server.navigate).toHaveBeenCalledWith({ to: '/library' })
  })

  it('gives a failure a reason a person can read, and nothing to open', async () => {
    server.items = [
      notification(1, {
        kind: 'job.failed',
        jobType: 'ingest.video',
        assetId: id(201),
        errorCode: 'video_unavailable',
        readAt: now
      }),
      notification(2, { kind: 'job.failed', jobType: 'ingest.url', assetId: null, title: null, errorCode: 'boom' }),
      notification(3, { assetId: null, jobType: 'ingest.video', readAt: now })
    ]
    renderBell()
    await waitFor(() => expect(listRequests().length).toBe(1))
    fireEvent.click(button())
    await waitFor(() => expect(row(1)).not.toBeNull())

    expect(row(1).dataset['kind']).toBe('job.failed')
    expect(row(1).textContent).toContain('product:activity.reason.videoUnavailable')
    expect(within(row(1)).queryByRole('button')).toBeNull()
    expect(row(2).textContent).toContain('product:notifications.untitled')
    expect(row(2).textContent).toContain('product:notifications.failed.link')
    expect(row(2).textContent).not.toContain('boom')
    // A finished job whose asset is gone has nothing to open either.
    expect(row(3).textContent).toContain('product:notifications.succeeded.video')
    expect(within(row(3)).queryByRole('button')).toBeNull()
  })

  it('says so when there is nothing, and when the list cannot be loaded', async () => {
    renderBell()
    await waitFor(() => expect(listRequests().length).toBe(1))
    fireEvent.click(button())
    expect(await screen.findByText('product:notifications.empty')).toBeTruthy()
    cleanup()

    server.get.mockRejectedValue(new Error('offline'))
    renderBell()
    fireEvent.click(button())
    expect((await screen.findByRole('alert')).textContent).toBe('product:notifications.loadFailed')
  })

  it('asks again on a timer, so a job started on the phone shows up here', async () => {
    vi.useFakeTimers()
    renderBell()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(listRequests().length).toBe(1)

    server.items = [notification(1)]
    server.unread = 1
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOTIFICATIONS_POLL_MS)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })

    expect(listRequests().length).toBe(2)
    expect(badge()?.textContent).toBe('1')
  })

  it('words each kind of notification', () => {
    expect(notificationTextKey({ kind: 'job.succeeded', jobType: 'ingest.video', errorCode: null })).toBe(
      'product:notifications.succeeded.video'
    )
    expect(notificationTextKey({ kind: 'job.succeeded', jobType: 'ingest.url', errorCode: null })).toBe(
      'product:notifications.succeeded.link'
    )
    expect(notificationTextKey({ kind: 'job.failed', jobType: 'ingest.url', errorCode: 'url_too_large' })).toBe(
      'product:activity.reason.linkTooLarge'
    )
    expect(notificationTextKey({ kind: 'job.failed', jobType: 'ingest.video', errorCode: null })).toBe(
      'product:notifications.failed.video'
    )
  })
})
