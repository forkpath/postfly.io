import type { ReactNode } from 'react'
import type { Asset } from '@libs/asset-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DOC_MIME } from '@libs/asset-contract'

import { STUDIO_DOC_LIMIT, StudioPage } from './studio-page'

const ORG = 'org-1'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-12-18T10:00:00.000Z'

function asset(n: number, overrides: Partial<Asset> = {}): Asset {
  return {
    id: id(n),
    type: 'doc',
    title: `Doc ${n}`,
    projectId: null,
    source: 'upload',
    sourceUrl: null,
    status: 'ready',
    mime: DOC_MIME,
    sizeBytes: 0,
    durationMs: null,
    width: null,
    height: null,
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

const server = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), navigate: vi.fn() }))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en' }
  })
}))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => server.navigate }))
vi.mock('../../../common/components/go-link', () => ({
  GoLink: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  )
}))
vi.mock('../product-shell', () => ({
  useWorkspaceId: () => 'org-1',
  ProductPage: (props: { title: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) => (
    <div>
      <h1>{props.title}</h1>
      <span data-testid="subtitle">{props.subtitle}</span>
      {props.actions}
      {props.children}
    </div>
  )
}))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))

function renderStudio() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <StudioPage />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  server.navigate.mockReset()
  server.get.mockReset().mockResolvedValue({
    items: [asset(1), asset(2, { mime: 'text/markdown', title: 'notes.md' }), asset(3)],
    nextCursor: null
  })
  server.post.mockReset().mockResolvedValue({
    id: id(9),
    title: 'Untitled',
    projectId: null,
    workspaceRole: 'editor',
    role: 'owner',
    wordCount: 0,
    contentUpdatedAt: null,
    deletedAt: null,
    members: [],
    createdAt: now,
    updatedAt: now
  })
})
afterEach(cleanup)

describe('@m1.2 P-2.4 Studio', () => {
  it('lists the documents that open in the editor and links each to its page', async () => {
    renderStudio()
    const links = await screen.findAllByRole('link')
    expect(links.map(link => link.getAttribute('href'))).toEqual([`/studio/${id(1)}`, `/studio/${id(3)}`])
    expect(links[0]?.getAttribute('aria-label')).toBe('product:studio.open {"title":"Doc 1"}')
    expect(screen.queryByText('notes.md')).toBeNull()
    expect(screen.getByTestId('subtitle').textContent).toBe('product:studio.subtitle {"count":2}')
    expect(server.get).toHaveBeenCalledWith(`/organizations/${ORG}/assets`, {
      params: { types: 'doc', limit: STUDIO_DOC_LIMIT }
    })
  })

  it('creates an empty document and opens it', async () => {
    renderStudio()
    await screen.findAllByRole('link')
    fireEvent.click(screen.getByTestId('studio-new-doc'))
    await waitFor(() => expect(server.navigate).toHaveBeenCalledWith({ to: `/studio/${id(9)}` }))
    expect(server.post).toHaveBeenCalledWith(`/organizations/${ORG}/docs`, {})
  })

  it('invites to write the first document when there is none', async () => {
    server.get.mockResolvedValue({ items: [], nextCursor: null })
    renderStudio()
    expect(await screen.findByRole('heading', { level: 2, name: 'product:studio.empty.title' })).toBeTruthy()
    expect(screen.getByTestId('subtitle').textContent).toBe('')
    fireEvent.click(screen.getAllByRole('button', { name: 'product:studio.new' })[1] as HTMLElement)
    await waitFor(() => expect(server.navigate).toHaveBeenCalled())
  })

  it('says when the list or a new document fails, and retries the list', async () => {
    server.get.mockRejectedValueOnce(new Error('offline'))
    server.post.mockRejectedValue(new Error('offline'))
    renderStudio()
    expect((await screen.findByRole('alert')).textContent).toBe('product:studio.loadFailed')

    fireEvent.click(screen.getByRole('button', { name: 'product:studio.retry' }))
    await screen.findAllByRole('link')
    fireEvent.click(screen.getByTestId('studio-new-doc'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('product:studio.createFailed'))
    expect(server.navigate).not.toHaveBeenCalled()
  })
})
