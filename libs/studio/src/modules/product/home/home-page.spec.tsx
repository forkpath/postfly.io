import type { ReactNode } from 'react'
import type { Asset, Job, Usage } from '@libs/asset-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HOME_POLL_MS, HOME_RECENT_LIMIT, HomePage } from './home-page'

const ORG = 'org-1'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-12-17T10:00:00.000Z'

function asset(n: number, overrides: Partial<Asset> = {}): Asset {
  return {
    id: id(n),
    type: 'image',
    title: `Shot ${n}`,
    projectId: null,
    source: 'upload',
    sourceUrl: null,
    sourceTitle: null,
    status: 'ready',
    mime: 'image/png',
    sizeBytes: 2048,
    durationMs: null,
    width: 640,
    height: 480,
    tagIds: [],
    duplicateOfId: null,
    thumbnailUrl: `https://cdn.example.test/${n}.webp`,
    deletedAt: null,
    createdBy: 'user-1',
    createdAt: now,
    updatedAt: now,
    ...overrides
  }
}
function job(n: number, overrides: Partial<Job> = {}): Job {
  return {
    id: id(500 + n),
    type: 'media.make-preview',
    status: 'running',
    progress: 35,
    assetId: id(n),
    assetTitle: `Shot ${n}`,
    parentRunId: null,
    attempts: 1,
    error: null,
    createdAt: now,
    updatedAt: now,
    startedAt: now,
    finishedAt: null,
    ...overrides
  }
}
const USAGE: Usage = {
  assetCount: 3,
  trashedCount: 2,
  storageBytes: 4 * 1024 ** 3,
  byType: [
    { type: 'image', count: 1, bytes: 1024 ** 3 },
    { type: 'video', count: 2, bytes: 3 * 1024 ** 3 },
    { type: 'audio', count: 0, bytes: 0 },
    { type: 'doc', count: 0, bytes: 0 }
  ]
}

const server = vi.hoisted(() => ({
  assets: [] as unknown[],
  jobs: [] as unknown[],
  usage: null as unknown,
  fail: null as string | null,
  get: vi.fn(),
  uploads: [] as unknown[],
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
vi.mock('../product-shell', () => ({
  useWorkspaceId: () => 'org-1',
  ProductPage: ({ title, children }: { title: string; children: ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  )
}))
vi.mock('../uploads', () => ({ useUploads: () => ({ items: server.uploads, active: server.uploads.length }) }))
vi.mock('../library/library-intent', () => ({ useLibraryIntent: () => ({ send: server.send }) }))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))

function renderHome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <HomePage />
    </QueryClientProvider>
  )
}
const requests = (path: string) => server.get.mock.calls.filter(([url]) => url === `/organizations/${ORG}/${path}`)
const section = (name: string) => screen.getByRole('region', { name })

beforeEach(() => {
  server.assets = [
    asset(1),
    asset(2, { type: 'video', status: 'failed', thumbnailUrl: null, width: null, height: null })
  ]
  server.jobs = []
  server.usage = USAGE
  server.uploads = []
  server.fail = null
  server.navigate.mockReset()
  server.send.mockReset()
  server.get.mockReset().mockImplementation(async (url: string) => {
    if (server.fail && url.endsWith(server.fail)) throw new Error('offline')
    if (url.endsWith('/assets')) return { items: server.assets, nextCursor: null }
    if (url.endsWith('/jobs')) return { items: server.jobs, nextCursor: null }
    return server.usage
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('@m1.1 P-7.1 Home', () => {
  it('shows the latest assets and opens one in the library', async () => {
    renderHome()
    const recent = await waitFor(() => section('product:home.recent'))
    await waitFor(() => expect(within(recent).getAllByRole('listitem')).toHaveLength(2))
    expect(requests('assets')[0]?.[1]).toEqual({ params: { limit: HOME_RECENT_LIMIT } })
    const [first, second] = within(recent).getAllByRole('listitem')
    expect(first?.textContent).toContain('Shot 1')
    expect(first?.textContent).toContain('product:library.type.image · 640×480')
    expect(first?.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example.test/1.webp')
    expect(second?.dataset['status']).toBe('failed')

    fireEvent.click(within(recent).getByRole('button', { name: 'product:library.open {"title":"Shot 2"}' }))
    expect(server.send).toHaveBeenCalledWith({ kind: 'asset', assetId: id(2) })
    expect(server.navigate).toHaveBeenCalledWith({ to: '/library' })

    fireEvent.click(within(recent).getByRole('button', { name: 'product:home.viewAll' }))
    expect(server.send).toHaveBeenCalledTimes(1)
    expect(server.navigate).toHaveBeenCalledTimes(2)
  })

  it('lists uploads and unfinished jobs as in progress, and says so when there are none', async () => {
    renderHome()
    const progress = await waitFor(() => section('product:home.inProgress'))
    expect(within(progress).getByText('product:home.nothingRunning')).toBeTruthy()
    cleanup()

    server.uploads = [
      { key: 'u1', name: 'a.mov', state: 'uploading', percent: 42 },
      { key: 'u2', name: 'b.mov', state: 'queued', percent: 0 },
      { key: 'u3', name: 'c.mov', state: 'done', percent: 100 },
      { key: 'u4', name: 'd.mov', state: 'failed', percent: 10 }
    ]
    server.jobs = [job(1), job(2, { status: 'queued', progress: 0 }), job(3, { status: 'succeeded', progress: 100 })]
    renderHome()
    const rows = await waitFor(() => {
      const found = within(section('product:home.inProgress')).getAllByRole('listitem')
      expect(found).toHaveLength(4)
      return found
    })
    expect(rows.map(row => row.textContent)).toEqual([
      'a.movproduct:home.uploading · 42%',
      'b.movproduct:activity.status.queued',
      'Shot 1product:activity.status.running · 35%',
      'Shot 2product:activity.status.queued'
    ])
    expect(within(section('product:home.inProgress')).getAllByRole('progressbar')).toHaveLength(2)
  })

  it('adds up storage per type and mentions the trash only when it holds something', async () => {
    renderHome()
    const total = await screen.findByTestId('home-storage-total')
    const storage = section('product:home.storage')
    expect(total.textContent).toBe('4.0 GB')
    expect(storage.textContent).toContain('product:home.assets {"count":3}')
    expect(
      within(storage)
        .getAllByRole('listitem')
        .map(item => item.textContent)
    ).toEqual([
      'product:library.type.image1 · 1.0 GB',
      'product:library.type.video2 · 3.0 GB',
      'product:library.type.audio0 · 0 B',
      'product:library.type.doc0 · 0 B'
    ])
    expect(storage.textContent).toContain('product:home.trashNote {"count":2}')
    cleanup()

    server.usage = { ...USAGE, trashedCount: 0 }
    renderHome()
    await screen.findByTestId('home-storage-total')
    expect(section('product:home.storage').textContent).not.toContain('product:home.trashNote')
  })

  it('welcomes an empty workspace, and stops doing so as soon as something is uploading', async () => {
    server.assets = []
    renderHome()
    expect(await screen.findByText('product:empty.home.title')).toBeTruthy()
    expect(screen.queryByRole('region')).toBeNull()
    cleanup()

    server.uploads = [{ key: 'u1', name: 'first.png', state: 'uploading', percent: 5 }]
    renderHome()
    await waitFor(() => expect(section('product:home.inProgress').textContent).toContain('first.png'))
    expect(screen.queryByText('product:empty.home.title')).toBeNull()
  })

  it('keeps the rest of the page when one part cannot be loaded', async () => {
    server.fail = '/usage'
    renderHome()
    await waitFor(() => expect(section('product:home.storage').textContent).toContain('product:home.loadFailed'))
    expect(within(section('product:home.recent')).getAllByRole('listitem')).toHaveLength(2)
    cleanup()

    server.fail = '/assets'
    renderHome()
    expect((await screen.findByRole('alert')).textContent).toBe('product:home.loadFailed')
    expect(await screen.findByTestId('home-storage-total')).toBeTruthy()
  })

  it('refreshes recent assets while one is still processing, and stops when all are ready', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    server.assets = [asset(1, { status: 'processing', thumbnailUrl: null })]
    renderHome()
    const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    await advance(10)
    expect(requests('assets')).toHaveLength(1)
    server.assets = [asset(1)]
    await advance(HOME_POLL_MS + 50)
    expect(requests('assets')).toHaveLength(2)
    await advance(HOME_POLL_MS * 3)
    expect(requests('assets')).toHaveLength(2)
  })
})
