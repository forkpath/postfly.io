import type { LibraryIntent } from '../library/library-intent'

import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { LibraryIntentProvider, useLibraryIntent } from '../library/library-intent'
import { CommandPalette, PALETTE_ASSET_LIMIT } from './command-palette'

const ORG = 'org-1'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-12-17T10:00:00.000Z'

const asset = (n: number, title: string, projectId: string | null = null) => ({
  id: id(n),
  type: 'image',
  title,
  projectId,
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
  updatedAt: now
})

const server = vi.hoisted(() => ({ get: vi.fn(), navigate: vi.fn() }))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => server.navigate }))
vi.mock('../product-shell', () => ({ useWorkspaceId: () => 'org-1' }))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))

/** Shows what the Library would receive. */
function IntentProbe({ onIntent }: { onIntent: (intent: LibraryIntent) => void }) {
  const { intent } = useLibraryIntent()
  if (intent) onIntent(intent)
  return null
}

function Harness({ onIntent }: { onIntent: (intent: LibraryIntent) => void }) {
  const [open, setOpen] = useState(true)
  return (
    <LibraryIntentProvider>
      <span data-testid="state">{open ? 'open' : 'closed'}</span>
      <CommandPalette open={open} onOpenChange={setOpen} />
      <IntentProbe onIntent={onIntent} />
    </LibraryIntentProvider>
  )
}

function renderPalette() {
  const onIntent = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <Harness onIntent={onIntent} />
    </QueryClientProvider>
  )
  return { onIntent }
}

const searches = () =>
  server.get.mock.calls.filter(([url]) => url === `/organizations/${ORG}/assets`).map(([, config]) => config.params)
const type = (text: string) =>
  fireEvent.change(screen.getByPlaceholderText('product:command.placeholder'), { target: { value: text } })
const option = (name: string | RegExp) => screen.getByRole('option', { name })

beforeAll(() => {
  // cmdk measures and scrolls its list; jsdom has neither API.
  const nothing = () => undefined
  globalThis.ResizeObserver = class {
    observe = nothing
    unobserve = nothing
    disconnect = nothing
  }
  Element.prototype.scrollIntoView = () => undefined
})

beforeEach(() => {
  server.navigate.mockReset()
  server.get.mockReset().mockImplementation(async (url: string, config?: { params?: { q?: string } }) => {
    if (url.endsWith('/assets')) {
      const q = config?.params?.q ?? ''
      return {
        items: q.startsWith('coast') ? [asset(1, 'Coast video', id(50)), asset(2, 'Coast still')] : [],
        nextCursor: null
      }
    }
    if (url.endsWith('/projects'))
      return {
        items: [
          { id: id(50), name: 'Coastline', color: null, sortOrder: 0, createdAt: now, updatedAt: now },
          { id: id(51), name: 'Podcast', color: null, sortOrder: 1, createdAt: now, updatedAt: now }
        ]
      }
    if (url.endsWith('/tags')) return { items: [{ id: id(60), name: 'coast-hero', color: null, createdAt: now }] }
    return { items: [] }
  })
})
afterEach(cleanup)

describe('@m1.1 P-4.2 CommandPalette', () => {
  it('starts with the pages to jump to and asks the server for nothing', async () => {
    renderPalette()
    expect(option('product:nav.home')).toBeTruthy()
    expect(option('product:nav.publish')).toBeTruthy()
    expect(screen.queryByText('product:command.assets')).toBeNull()
    expect(searches()).toEqual([])

    fireEvent.click(option('product:nav.studio'))
    expect(server.navigate).toHaveBeenCalledWith({ to: '/studio' })
    expect(screen.getByTestId('state').textContent).toBe('closed')
  })

  it('searches assets on the server once typing stops, and matches projects and tags by name', async () => {
    renderPalette()
    type('co')
    type('coast')
    expect(screen.getByRole('status').textContent).toBe('product:command.searching')
    await screen.findByRole('option', { name: /Coast video/ })
    expect(searches()).toEqual([{ q: 'coast', limit: PALETTE_ASSET_LIMIT }])
    // The asset shows the project it belongs to.
    expect(option(/Coast video/).textContent).toContain('Coastline')
    expect(option('Coastline')).toBeTruthy()
    expect(option('coast-hero')).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'Podcast' })).toBeNull()
    expect(screen.queryByText('product:command.goTo')).toBeNull()
    expect(option('product:command.searchLibrary {"query":"coast"}')).toBeTruthy()
  })

  it('opens the chosen asset in the Library', async () => {
    const { onIntent } = renderPalette()
    type('coast')
    fireEvent.click(await screen.findByRole('option', { name: /Coast still/ }))
    expect(onIntent).toHaveBeenLastCalledWith({ kind: 'asset', assetId: id(2) })
    expect(server.navigate).toHaveBeenCalledWith({ to: '/library' })
    expect(screen.getByTestId('state').textContent).toBe('closed')
  })

  it('turns a project into a Library filter', async () => {
    const { onIntent } = renderPalette()
    type('coast')
    await screen.findByRole('option', { name: 'Coastline' })
    fireEvent.click(option('Coastline'))
    expect(onIntent).toHaveBeenLastCalledWith({ kind: 'filter', filter: { projectId: id(50) } })
  })

  it('filters by tag, and by the typed words when nothing else fits', async () => {
    const first = renderPalette()
    type('coast')
    fireEvent.click(await screen.findByRole('option', { name: 'coast-hero' }))
    expect(first.onIntent).toHaveBeenLastCalledWith({ kind: 'filter', filter: { tagIds: [id(60)] } })
    cleanup()

    const second = renderPalette()
    type('  zebra ')
    await waitFor(() => expect(searches()).toContainEqual({ q: 'zebra', limit: PALETTE_ASSET_LIMIT }))
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    expect(screen.queryByRole('option', { name: /Coast/ })).toBeNull()
    fireEvent.click(option('product:command.searchLibrary {"query":"zebra"}'))
    expect(second.onIntent).toHaveBeenLastCalledWith({ kind: 'filter', filter: { q: 'zebra' } })
    expect(server.navigate).toHaveBeenLastCalledWith({ to: '/library' })
  })

  it('closes on Escape', async () => {
    renderPalette()
    type('coast')
    await screen.findByRole('option', { name: /Coast video/ })
    act(() => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    })
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('closed'))
  })
})
