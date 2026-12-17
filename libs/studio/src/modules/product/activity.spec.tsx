import type { Job } from '@libs/asset-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ACTIVITY_IDLE_POLL_MS, ACTIVITY_LIMIT, ACTIVITY_POLL_MS, ActivityButton, jobReasonKey } from './activity'

const ORG = 'org-1'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-12-17T10:00:00.000Z'

function job(n: number, overrides: Partial<Job> = {}): Job {
  return {
    id: id(n),
    type: 'media.extract-metadata',
    status: 'succeeded',
    progress: 100,
    assetId: id(100 + n),
    assetTitle: `Clip ${n}`,
    parentRunId: null,
    attempts: 1,
    error: null,
    createdAt: now,
    updatedAt: now,
    startedAt: now,
    finishedAt: now,
    ...overrides
  }
}
const FAILED = job(2, {
  status: 'failed',
  progress: 40,
  error: { code: 'unreadable_media', message: 'moov atom not found at /tmp/job-1/input' }
})

const server = vi.hoisted(() => ({ jobs: [] as unknown[], get: vi.fn(), post: vi.fn(), uploads: 0 }))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en' }
  })
}))
vi.mock('./product-shell', () => ({ useWorkspaceId: () => 'org-1' }))
vi.mock('./uploads', () => ({ useUploads: () => ({ active: server.uploads }) }))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))

function renderActivity() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  render(
    <QueryClientProvider client={client}>
      <ActivityButton />
    </QueryClientProvider>
  )
  return { invalidate }
}
const button = () => screen.getByTestId('activity-button')
const listRequests = () => server.get.mock.calls.filter(([url]) => url === `/organizations/${ORG}/jobs`)
const row = (n: number) => document.querySelector(`[data-job="${id(n)}"]`) as HTMLElement
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  server.uploads = 0
  server.jobs = []
  server.get.mockReset().mockImplementation(async () => ({ items: server.jobs, nextCursor: null }))
  server.post.mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('@m1.1 P-7.2 Activity', () => {
  it('counts uploads and unfinished jobs together, and shows nothing running when all is done', async () => {
    server.uploads = 2
    server.jobs = [job(1, { status: 'running', progress: 30, finishedAt: null }), job(2), job(3, { status: 'queued' })]
    renderActivity()
    await waitFor(() => expect(button().textContent).toBe('product:topbar.activityRunning {"count":4}'))
    expect(listRequests()[0]?.[1]).toEqual({ params: { limit: ACTIVITY_LIMIT } })
    cleanup()

    server.uploads = 0
    server.jobs = [job(2)]
    renderActivity()
    await waitFor(() => expect(listRequests().length).toBe(2))
    expect(button().textContent).toBe('')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('lists recent jobs with what they are, how far along, and a reason a person can read', async () => {
    server.jobs = [
      job(1, { status: 'running', progress: 30, finishedAt: null, type: 'media.make-preview' }),
      FAILED,
      job(3, { assetTitle: null })
    ]
    renderActivity()
    fireEvent.click(button())
    await waitFor(() => expect(row(1)).not.toBeNull())

    expect(row(1).dataset['status']).toBe('running')
    expect(row(1).textContent).toContain('Clip 1')
    expect(row(1).textContent).toContain('product:activity.type.makePreview')
    expect(row(1).textContent).toContain('product:library.uploadProgress {"percent":30}')
    expect(within(row(1)).getByRole('progressbar')).toBeTruthy()
    expect(within(row(1)).queryByRole('button')).toBeNull()

    expect(within(row(2)).getByRole('alert').textContent).toBe('product:activity.reason.unreadableMedia')
    // The worker's own message names internal paths; it never reaches the screen.
    expect(row(2).textContent).not.toContain('moov atom')
    expect(within(row(2)).getByRole('button').textContent).toBe('product:activity.retry')

    expect(row(3).textContent).toContain('product:activity.deletedAsset')
    expect(row(3).textContent).toContain('product:activity.status.succeeded')
    expect(within(row(3)).queryByRole('button')).toBeNull()
  })

  it('names known failures and falls back to a general reason for the rest', () => {
    expect(jobReasonKey({ error: { code: 'ffmpeg_failed', message: '' } })).toBe(
      'product:activity.reason.conversionFailed'
    )
    expect(jobReasonKey({ error: { code: 'asset_missing', message: '' } })).toBe('product:activity.reason.assetMissing')
    expect(jobReasonKey({ error: { code: 'toString', message: '' } })).toBe('product:activity.reason.unknown')
    expect(jobReasonKey({ error: null })).toBe('product:activity.reason.unknown')
  })

  it('retries a failed job and refreshes jobs and assets', async () => {
    server.jobs = [FAILED]
    server.post.mockImplementation(async () => {
      const queued = job(2, { status: 'queued', progress: 0, finishedAt: null })
      server.jobs = [queued]
      return queued
    })
    const { invalidate } = renderActivity()
    fireEvent.click(button())
    fireEvent.click(await screen.findByRole('button', { name: 'product:activity.retry' }))

    await waitFor(() => expect(row(2).dataset['status']).toBe('queued'))
    expect(server.post.mock.calls).toEqual([[`/organizations/${ORG}/jobs/${id(2)}/retry`]])
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['content', ORG, 'jobs'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['content', ORG, 'assets'] })
    expect(screen.queryByRole('button', { name: 'product:activity.retry' })).toBeNull()
    expect(button().textContent).toBe('product:topbar.activityRunning {"count":1}')
  })

  it('says so when a retry is refused, and shows what the server holds now', async () => {
    server.jobs = [FAILED]
    server.post.mockRejectedValue(new Error('job_not_failed'))
    renderActivity()
    fireEvent.click(button())
    fireEvent.click(await screen.findByRole('button', { name: 'product:activity.retry' }))
    await waitFor(() => expect(within(row(2)).getByRole('alert').textContent).toBe('product:activity.retryFailed'))
    await waitFor(() => expect(listRequests().length).toBeGreaterThan(1))
  })

  it('checks often while something is running or the panel is open, and rarely otherwise', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    server.jobs = [job(1)]
    renderActivity()
    await advance(10)
    expect(listRequests()).toHaveLength(1)
    await advance(ACTIVITY_POLL_MS * 3)
    expect(listRequests()).toHaveLength(1)
    await advance(ACTIVITY_IDLE_POLL_MS)
    expect(listRequests()).toHaveLength(2)

    server.jobs = [job(1, { status: 'running', progress: 10, finishedAt: null })]
    await advance(ACTIVITY_IDLE_POLL_MS)
    const before = listRequests().length
    await advance(ACTIVITY_POLL_MS + 50)
    expect(listRequests().length).toBe(before + 1)
  })

  it('asks again the moment the panel opens or an upload finishes, without waiting for the next check', async () => {
    server.uploads = 1
    server.jobs = [job(1)]
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = (
      <QueryClientProvider client={client}>
        <ActivityButton />
      </QueryClientProvider>
    )
    const { rerender } = render(view)
    await waitFor(() => expect(listRequests()).toHaveLength(1))

    // The upload is done: its job exists only now.
    server.uploads = 0
    server.jobs = [job(2, { status: 'running', progress: 5, finishedAt: null }), job(1)]
    rerender(view)
    await waitFor(() => expect(listRequests()).toHaveLength(2))
    await waitFor(() => expect(button().textContent).toBe('product:topbar.activityRunning {"count":1}'))

    server.jobs = [FAILED, job(1)]
    fireEvent.click(button())
    await waitFor(() => expect(row(2)?.dataset['status']).toBe('failed'))
    expect(listRequests()).toHaveLength(3)
  })

  it('tells loading, empty and failed apart', async () => {
    renderActivity()
    fireEvent.click(button())
    expect(await screen.findByText('product:activity.empty')).toBeTruthy()
    cleanup()

    server.get.mockRejectedValue(new Error('offline'))
    renderActivity()
    fireEvent.click(button())
    expect((await screen.findByRole('alert')).textContent).toBe('product:activity.loadFailed')
  })
})
