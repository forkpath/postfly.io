import type { ReactNode } from 'react'
import type { Asset } from '@libs/asset-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LibraryIntentProvider, useLibraryIntent } from './library-intent'
import { LibraryPage } from './library-page'

const ORG = 'org-1'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-12-17T10:00:00.000Z'

function asset(n: number, overrides: Partial<Asset> = {}): Asset {
  return {
    id: id(n),
    type: 'image',
    title: `Asset ${n}`,
    projectId: null,
    source: 'upload',
    sourceUrl: null,
    sourceTitle: null,
    status: 'ready',
    mime: 'image/png',
    sizeBytes: 2048,
    durationMs: null,
    width: 800,
    height: 600,
    tagIds: [],
    duplicateOfId: null,
    thumbnailUrl: null,
    deletedAt: null,
    createdBy: 'user-1',
    createdAt: now,
    updatedAt: now,
    ...overrides
  }
}

const server = vi.hoisted(() => ({
  assets: [] as unknown[],
  views: [] as unknown[],
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn()
}))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en' }
  })
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../product-shell', () => ({
  useWorkspaceId: () => 'org-1',
  ProductPage: ({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) => (
    <div>
      <h1>{title}</h1>
      <span data-testid="subtitle">{subtitle}</span>
      {children}
    </div>
  )
}))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <LibraryPage />
    </QueryClientProvider>
  )
}

type ListParams = Record<string, string | number | undefined>
const listCalls = (): ListParams[] =>
  server.get.mock.calls.filter(([url]) => url === `/organizations/${ORG}/assets`).map(([, config]) => config.params)
const lastList = (): ListParams => {
  const calls = listCalls()
  return calls[calls.length - 1] ?? {}
}
const card = (title: string) => screen.getByRole('heading', { name: title }).closest('article') as HTMLElement

beforeEach(() => {
  window.localStorage.clear()
  server.assets = [
    asset(1, { thumbnailUrl: 'https://storage.test/1.webp?sig=1' }),
    asset(2, { duplicateOfId: id(1) }),
    asset(3, { type: 'video', mime: 'video/mp4', durationMs: 65_000 }),
    asset(4),
    asset(5, { status: 'failed' })
  ]
  server.views = [
    {
      id: id(90),
      name: 'Recent video',
      filter: { types: ['video'], range: 'last7d' },
      sortOrder: 0,
      createdAt: now,
      updatedAt: now
    }
  ]
  server.get.mockReset().mockImplementation(async (url: string) => {
    if (url.endsWith('/assets')) return { items: server.assets, nextCursor: null }
    if (url.endsWith('/views')) return { items: server.views }
    return { items: [] }
  })
  server.post.mockReset().mockImplementation(async (_url: string, body: { ids: string[] }) => ({ ids: body.ids }))
  server.patch.mockReset()
  server.delete.mockReset().mockResolvedValue({ id: id(90) })
})
afterEach(cleanup)

describe('@m1.1 LibraryPage', () => {
  it('P-4.4 shows thumbnails, duplicates and failures, and counts what is loaded', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Asset 1' })

    expect(card('Asset 1').querySelector('img')?.getAttribute('src')).toBe('https://storage.test/1.webp?sig=1')
    expect(card('Asset 4').querySelector('img')).toBeNull()
    expect(within(card('Asset 2')).getByText('product:library.duplicate.badge')).toBeTruthy()
    expect(within(card('Asset 5')).getByText('product:library.status.failed')).toBeTruthy()
    expect(within(card('Asset 3')).getAllByText(/01:05/).length).toBeGreaterThan(0)
    expect(screen.getByTestId('subtitle').textContent).toBe('product:library.count {"count":5}')
    expect(listCalls()).toEqual([{ limit: 100, cursor: undefined }])
  })

  it('P-4.1 combines type chips and a saved view into one request, and clears them again', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Asset 1' })

    fireEvent.click(screen.getByRole('button', { name: 'product:library.filter.video' }))
    fireEvent.click(screen.getByRole('button', { name: 'product:library.filter.image' }))
    await waitFor(() => expect(lastList()).toMatchObject({ types: 'image,video' }))
    expect(screen.getByRole('button', { name: 'product:library.filter.all' }).getAttribute('aria-pressed')).toBe(
      'false'
    )

    // 打开保存的视图：换成它的条件，相对时间段展开成起始时间。
    fireEvent.click(screen.getByRole('button', { name: 'Recent video' }))
    await waitFor(() => expect(lastList()['types']).toBe('video'))
    expect(Date.parse(String(lastList()['createdFrom']))).toBeLessThan(Date.now() - 6 * 24 * 3_600_000)
    expect(screen.getByRole('button', { name: 'Recent video' }).getAttribute('aria-pressed')).toBe('true')
    // 已经对应一个视图时不再提示保存。
    expect(screen.queryByRole('button', { name: 'product:library.views.save' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'product:library.clear' }))
    await waitFor(() => expect(lastList()).toEqual({ limit: 100, cursor: undefined }))

    fireEvent.click(screen.getByRole('button', { name: 'product:library.views.delete {"name":"Recent video"}' }))
    await waitFor(() => expect(server.delete).toHaveBeenCalledWith(`/organizations/${ORG}/views/${id(90)}`))
  })

  it('P-4.1 searches by name after typing stops', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Asset 1' })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'coa' } })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'coast' } })
    await waitFor(() => expect(lastList()).toMatchObject({ q: 'coast' }))
    expect(listCalls().some(params => params.q === 'coa')).toBe(false)
  })

  it('P-4.1 keeps a filter chosen while the search box is still waiting', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Asset 1' })
    // 改完搜索词马上点类型：搜索词稍后生效时，不能把刚选的类型盖掉。
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'coast' } })
    fireEvent.click(screen.getByRole('button', { name: 'product:library.filter.video' }))
    await waitFor(() => expect(lastList()).toMatchObject({ q: 'coast', types: 'video' }))
    expect(screen.getByRole('button', { name: 'product:library.filter.video' }).getAttribute('aria-pressed')).toBe(
      'true'
    )
  })

  it('P-4.3 selects a range with shift and moves it to the trash in one request', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Asset 1' })
    expect(screen.queryByRole('toolbar')).toBeNull()

    fireEvent.click(within(card('Asset 2')).getByRole('checkbox'))
    fireEvent.click(within(card('Asset 4')).getByRole('checkbox'), { shiftKey: true })
    const bar = screen.getByRole('toolbar', { name: 'product:library.batch.label' })
    expect(within(bar).getByRole('status').textContent).toBe('product:library.batch.selected {"count":3}')
    expect(card('Asset 3').dataset['selected']).toBe('true')
    expect(card('Asset 1').dataset['selected']).toBe('false')

    // 已经在选择时，点卡片是继续选择而不是打开详情。
    fireEvent.click(within(card('Asset 1')).getByRole('button', { name: 'product:library.open {"title":"Asset 1"}' }))
    expect(within(bar).getByRole('status').textContent).toBe('product:library.batch.selected {"count":4}')
    expect(screen.queryByTestId('asset-detail')).toBeNull()

    fireEvent.click(within(bar).getByRole('button', { name: 'product:library.trash.move' }))
    await waitFor(() =>
      expect(server.post).toHaveBeenCalledWith(`/organizations/${ORG}/assets/batch`, {
        ids: [id(2), id(3), id(4), id(1)],
        action: { type: 'trash' }
      })
    )
    await waitFor(() => expect(screen.queryByRole('toolbar')).toBeNull())
  })

  it('P-4.5 lists the trash, restores from it and asks before deleting forever', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Asset 1' })

    fireEvent.click(screen.getByRole('button', { name: 'product:library.trash.title' }))
    await waitFor(() => expect(lastList()).toMatchObject({ trashed: 'true' }))
    expect(screen.getByText('product:library.trash.notice {"days":30}')).toBeTruthy()
    await screen.findByRole('heading', { name: 'Asset 1' })

    fireEvent.click(within(card('Asset 1')).getByRole('checkbox'))
    const bar = screen.getByRole('toolbar')
    expect(within(bar).queryByRole('button', { name: 'product:library.trash.move' })).toBeNull()
    fireEvent.click(within(bar).getByRole('button', { name: 'product:library.trash.purge' }))
    expect(server.post).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'product:library.trash.purge' }))
    await waitFor(() =>
      expect(server.post).toHaveBeenCalledWith(`/organizations/${ORG}/assets/batch`, {
        ids: [id(1)],
        action: { type: 'purge' }
      })
    )
  })

  it('remembers the list layout on this device', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Asset 1' })
    expect(screen.getByTestId('library-grid')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'product:library.layout.list' }))
    expect(screen.getByTestId('library-list')).toBeTruthy()
    expect(window.localStorage.getItem('postfly.library.layout')).toBe('list')
    cleanup()
    renderPage()
    await screen.findByTestId('library-list')
  })

  it('shows the list as a table: a header, hairline rows, nothing wraps (D-073)', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Asset 1' })
    // The grid has no column header.
    expect(screen.queryByTestId('library-list-header')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'product:library.layout.list' }))
    const header = screen.getByTestId('library-list-header')
    expect(header.textContent).toContain('product:library.columns.name')
    expect(header.textContent).toContain('product:library.columns.project')
    expect(header.textContent).toContain('product:library.columns.added')

    const rows = Array.from(screen.getByTestId('library-list').querySelectorAll('article'))
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      // A row is a line in a table, not a card.
      expect(row.className).toContain('border-b')
      expect(row.className).not.toMatch(/glass|rounded|shadow/)
      expect(row.querySelector('h3')?.className).toContain('truncate')
      expect(row.querySelector('time')?.className).toContain('whitespace-nowrap')
    }
    // The toolbar is one strip with a hairline; its controls are not glass pills.
    const toolbar = screen.getByTestId('library-toolbar')
    expect(toolbar.className).toContain('border-b')
    expect(toolbar.innerHTML).not.toMatch(/glass|rounded-full/)
  })
  it('P-4.2 follows a request from outside: a filter replaces the current one, an asset opens its detail', async () => {
    function Sender() {
      const { send } = useLibraryIntent()
      return (
        <>
          <button onClick={() => send({ kind: 'filter', filter: { q: 'coast', tagIds: [id(60)] } })}>
            send filter
          </button>
          <button onClick={() => send({ kind: 'asset', assetId: id(3) })}>send asset</button>
        </>
      )
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <LibraryIntentProvider>
          <Sender />
          <LibraryPage />
        </LibraryIntentProvider>
      </QueryClientProvider>
    )
    await screen.findByRole('heading', { name: 'Asset 1' })
    fireEvent.click(screen.getByRole('button', { name: 'product:library.filter.video' }))
    await waitFor(() => expect(lastList()).toMatchObject({ types: 'video' }))

    fireEvent.click(screen.getByText('send filter'))
    await waitFor(() => expect(lastList()).toEqual({ q: 'coast', tagIds: id(60), limit: 100, cursor: undefined }))
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('coast')

    server.get.mockClear()
    fireEvent.click(screen.getByText('send asset'))
    await waitFor(() =>
      expect(server.get.mock.calls.some(([url]) => url === `/organizations/${ORG}/assets/${id(3)}`)).toBe(true)
    )
    // The request is consumed: nothing is applied a second time.
    expect(lastList()).toEqual({})
  })

  it('@m1.3 C-1.5 opens the asset named by the caller (a link from the browser extension) and says so once', async () => {
    const opened = vi.fn()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <LibraryPage openAssetId={id(3)} onAssetOpened={opened} />
      </QueryClientProvider>
    )
    await waitFor(() =>
      expect(server.get.mock.calls.some(([url]) => url === `/organizations/${ORG}/assets/${id(3)}`)).toBe(true)
    )
    expect(opened).toHaveBeenCalledTimes(1)
  })
})
