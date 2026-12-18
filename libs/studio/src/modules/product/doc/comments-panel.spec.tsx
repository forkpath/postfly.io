import type { CollabSession } from './collab-session'
import type { CommentsPanelProps } from './comments-panel'
import type { DocCommentThread } from '@libs/asset-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { docKeys } from '@libs/api-client'

import { CommentsPanel } from './comments-panel'

const DOC_ID = '00000000-0000-4000-8000-000000000001'
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const NEW = '33333333-3333-4333-8333-333333333333'
const now = '2026-12-18T10:00:00.000Z'
const PATH = `/organizations/org-1/docs/${DOC_ID}/comments`

const FIRST: DocCommentThread['comments'][number] = {
  id: '00000000-0000-4000-8000-0000000000c1',
  author: { id: 'user-1', name: 'Mina', image: null },
  mine: true,
  body: 'Is 7 a.m. early enough?',
  createdAt: now
}

function thread(overrides: Partial<DocCommentThread> = {}): DocCommentThread {
  return {
    id: A,
    quote: 'the pagoda at dawn',
    status: 'open',
    detached: false,
    canResolve: true,
    canDelete: true,
    comments: [FIRST],
    createdAt: now,
    updatedAt: now,
    ...overrides
  }
}

const server = vi.hoisted(() => ({ post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))
vi.mock('../product-shell', () => ({ useWorkspaceId: () => 'org-1' }))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))

function renderPanel(props: Partial<CommentsPanelProps> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const threads = props.threads ?? [thread()]
  client.setQueryData(docKeys.comments('org-1', DOC_ID), { items: threads })
  const announceComments = vi.fn()
  const handlers = {
    onActivate: vi.fn(),
    onStarted: vi.fn(),
    onDraftDiscarded: vi.fn(),
    onRemoved: vi.fn(),
    onClose: vi.fn()
  }
  const view = render(
    <QueryClientProvider client={client}>
      <CommentsPanel
        docId={DOC_ID}
        session={{ announceComments } as unknown as CollabSession}
        threads={threads}
        anchored={new Set(threads.map(item => item.id))}
        loading={false}
        failed={false}
        draft={null}
        activeThreadId={null}
        newId={() => NEW}
        {...handlers}
        {...props}
      />
    </QueryClientProvider>
  )
  const cached = () =>
    client.getQueryData<{ items: DocCommentThread[] }>(docKeys.comments('org-1', DOC_ID))?.items ?? []
  return { ...view, ...handlers, announceComments, cached }
}
const rows = () => screen.queryAllByTestId('doc-comment-thread')
const input = (within_: HTMLElement) => within(within_).getByTestId('doc-comment-input') as HTMLTextAreaElement

beforeEach(() => {
  server.post.mockReset()
  server.patch.mockReset()
  server.delete.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('@m1.2 P-2.4 comments panel', () => {
  it('lists open threads with their quote and comments, and resolved ones on their own tab', () => {
    renderPanel({
      threads: [
        thread(),
        thread({
          id: B,
          status: 'resolved',
          quote: 'the lanes',
          comments: [{ ...FIRST, author: null }]
        })
      ]
    })
    expect(screen.getByTestId('doc-comments-open').textContent).toBe('product:doc.comments.open {"n":1}')
    expect(screen.getByTestId('doc-comments-resolved').textContent).toBe('product:doc.comments.resolved {"n":1}')
    expect(rows()).toHaveLength(1)
    expect(rows()[0]?.textContent).toContain('the pagoda at dawn')
    expect(rows()[0]?.textContent).toContain('Mina')
    expect(rows()[0]?.textContent).toContain('Is 7 a.m. early enough?')

    fireEvent.click(screen.getByTestId('doc-comments-resolved'))
    expect(rows()).toHaveLength(1)
    expect(rows()[0]?.dataset['thread']).toBe(B)
    // 评论的人已经离开组织。
    expect(rows()[0]?.textContent).toContain('product:doc.comments.formerMember')
    expect(within(rows()[0] as HTMLElement).getByTestId('doc-comment-resolve').textContent).toContain(
      'product:doc.comments.reopen'
    )
  })

  it('says so when there is nothing, while loading and when the list cannot be read', () => {
    renderPanel({ threads: [] })
    expect(screen.getByText('product:doc.comments.empty.open')).toBeTruthy()
    fireEvent.click(screen.getByTestId('doc-comments-resolved'))
    expect(screen.getByText('product:doc.comments.empty.resolved')).toBeTruthy()
    cleanup()
    renderPanel({ threads: [], loading: true })
    expect(screen.getByRole('status').textContent).toContain('product:doc.loading')
    cleanup()
    renderPanel({ threads: [], failed: true })
    expect(screen.getByText('product:doc.comments.loadFailed')).toBeTruthy()
  })

  it('starts a thread on the drafted text, then hands its id back to be marked and tells the others', async () => {
    const started = thread({ id: NEW, quote: 'by seven' })
    server.post.mockResolvedValue(started)
    const view = renderPanel({ threads: [], draft: { from: 4, to: 12, quote: 'by seven' } })
    const draft = screen.getByTestId('doc-comment-draft')
    expect(draft.textContent).toContain('by seven')
    const send = within(draft).getByTestId('doc-comment-send') as HTMLButtonElement
    expect(send.disabled).toBe(true)

    fireEvent.change(input(draft), { target: { value: '  Too late?  ' } })
    fireEvent.click(send)
    await waitFor(() => expect(view.onStarted).toHaveBeenCalledWith(NEW))
    expect(server.post).toHaveBeenCalledWith(PATH, { id: NEW, quote: 'by seven', body: 'Too late?' })
    expect(view.cached()).toEqual([started])
    expect(view.announceComments).toHaveBeenCalledTimes(1)
    expect(view.onActivate).toHaveBeenCalledWith(NEW)
  })

  it('keeps what was written when starting fails, and drops the draft on cancel', async () => {
    server.post.mockRejectedValue(new Error('down'))
    const view = renderPanel({ threads: [], draft: { from: 4, to: 12, quote: 'by seven' } })
    const draft = screen.getByTestId('doc-comment-draft')
    fireEvent.change(input(draft), { target: { value: 'Too late?' } })
    fireEvent.keyDown(input(draft), { key: 'Enter' })
    expect(await screen.findByTestId('doc-comments-error')).toBeTruthy()
    expect(input(draft).value).toBe('Too late?')
    expect(view.onStarted).not.toHaveBeenCalled()
    expect(view.announceComments).not.toHaveBeenCalled()

    fireEvent.click(within(draft).getByRole('button', { name: 'product:doc.comments.cancel' }))
    expect(view.onDraftDiscarded).toHaveBeenCalled()
  })

  it('replies in the active thread with Enter, and keeps Shift+Enter and composing input for the text', async () => {
    const replied = thread({
      comments: [FIRST, { ...FIRST, id: NEW, mine: false, body: 'Sunrise is at 6:50.' }]
    })
    server.post.mockResolvedValue(replied)
    const view = renderPanel({ activeThreadId: A })
    const row = rows()[0] as HTMLElement
    expect(row.dataset['active']).toBe('true')
    fireEvent.change(input(row), { target: { value: 'Sunrise is at 6:50.' } })
    fireEvent.keyDown(input(row), { key: 'Enter', shiftKey: true })
    fireEvent.keyDown(input(row), { key: 'Enter', isComposing: true })
    expect(server.post).not.toHaveBeenCalled()

    fireEvent.keyDown(input(row), { key: 'Enter' })
    await waitFor(() => expect(view.cached()).toEqual([replied]))
    expect(server.post).toHaveBeenCalledWith(`${PATH}/${A}/replies`, { body: 'Sunrise is at 6:50.' })
    await waitFor(() => expect(input(row).value).toBe(''))
    expect(view.announceComments).toHaveBeenCalledTimes(1)
  })

  it('offers the reply box only in the thread being read', () => {
    renderPanel({ threads: [thread(), thread({ id: B })], activeThreadId: B })
    expect(within(rows()[0] as HTMLElement).queryByTestId('doc-comment-input')).toBeNull()
    expect(within(rows()[1] as HTMLElement).getByTestId('doc-comment-input')).toBeTruthy()
  })

  it('shows the text of a thread when it is picked', () => {
    const view = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'product:doc.comments.show {"quote":"the pagoda at dawn"}' }))
    expect(view.onActivate).toHaveBeenCalledWith(A)
  })

  it('resolves a thread, moves it to the other tab and puts it down', async () => {
    server.patch.mockResolvedValue(thread({ status: 'resolved' }))
    const view = renderPanel({ activeThreadId: A })
    fireEvent.click(screen.getByTestId('doc-comment-resolve'))
    await waitFor(() => expect(view.cached()[0]?.status).toBe('resolved'))
    expect(server.patch).toHaveBeenCalledWith(`${PATH}/${A}`, { status: 'resolved' })
    expect(view.onActivate).toHaveBeenCalledWith(null)
    expect(view.announceComments).toHaveBeenCalledTimes(1)
  })

  it('deletes a thread only after it is confirmed, and takes its mark off the text', async () => {
    const view = renderPanel({ activeThreadId: A })
    fireEvent.click(screen.getByTestId('doc-comment-delete'))
    expect(server.delete).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'product:doc.comments.cancel' }))
    expect(screen.queryByTestId('doc-comment-delete-confirm')).toBeNull()

    fireEvent.click(screen.getByTestId('doc-comment-delete'))
    fireEvent.click(screen.getByTestId('doc-comment-delete-confirm'))
    await waitFor(() => expect(view.onRemoved).toHaveBeenCalledWith(A))
    expect(server.delete).toHaveBeenCalledWith(`${PATH}/${A}`)
    expect(view.cached()).toEqual([])
    expect(view.onActivate).toHaveBeenCalledWith(null)
    expect(view.announceComments).toHaveBeenCalledTimes(1)
  })

  it('M1.2-A11 offers resolve and delete only to those the server says may', () => {
    renderPanel({ threads: [thread({ canResolve: false, canDelete: false })], activeThreadId: A })
    expect(screen.queryByTestId('doc-comment-resolve')).toBeNull()
    expect(screen.queryByTestId('doc-comment-delete')).toBeNull()
    // 只读成员仍然可以回复。
    expect(screen.getByTestId('doc-comment-input')).toBeTruthy()
  })

  it('M1.2-A10 shows a thread as detached when its text is no longer in the document', () => {
    renderPanel({ threads: [thread(), thread({ id: B })], anchored: new Set([A]) })
    expect(rows().map(row => row.dataset['detached'])).toEqual(['false', 'true'])
    expect(within(rows()[1] as HTMLElement).getByTestId('doc-comment-detached')).toBeTruthy()
    cleanup()
    // 正文还没显示出来时，以服务端记录为准。
    renderPanel({ threads: [thread({ detached: true })], anchored: null })
    expect(rows()[0]?.dataset['detached']).toBe('true')
  })

  it('switches to the tab of a thread picked in the text', () => {
    const threads = [thread(), thread({ id: B, status: 'resolved' })]
    const view = renderPanel({ threads })
    expect(rows()[0]?.dataset['thread']).toBe(A)
    const client = new QueryClient()
    view.rerender(
      <QueryClientProvider client={client}>
        <CommentsPanel
          docId={DOC_ID}
          session={null}
          threads={threads}
          anchored={null}
          loading={false}
          failed={false}
          draft={null}
          activeThreadId={B}
          onActivate={vi.fn()}
          onStarted={vi.fn()}
          onDraftDiscarded={vi.fn()}
          onRemoved={vi.fn()}
          onClose={vi.fn()}
        />
      </QueryClientProvider>
    )
    expect(rows()[0]?.dataset['thread']).toBe(B)
  })

  it('closes from its header', () => {
    const view = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'product:doc.comments.close' }))
    expect(view.onClose).toHaveBeenCalled()
  })
})
