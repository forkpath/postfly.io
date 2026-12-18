import type { ReactNode } from 'react'
import type { CollabSessionState } from './collab-session'
import type { CommentsPanelProps } from './comments-panel'
import type { Doc, DocCommentThread } from '@libs/asset-contract'
import type { Editor as TiptapEditor } from '@tiptap/react'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Editor } from '@tiptap/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createDocExtensions } from '@libs/doc-schema'

import { anchoredThreadIds } from './comment-anchors'
import { DocPage, titleColumns } from './doc-page'

const ORG = 'org-1'
const DOC_ID = '00000000-0000-4000-8000-000000000001'
const now = '2026-12-18T10:00:00.000Z'
const MEMORY_KEY = `postfly:doc:user-1:${DOC_ID}`
const THREAD = '11111111-1111-4111-8111-111111111111'
const OTHER_THREAD = '22222222-2222-4222-8222-222222222222'

function doc(overrides: Partial<Doc> = {}): Doc {
  return {
    id: DOC_ID,
    title: 'Kyoto in 3 days',
    projectId: null,
    workspaceRole: 'editor',
    role: 'owner',
    wordCount: 0,
    contentUpdatedAt: null,
    deletedAt: null,
    members: [],
    createdAt: now,
    updatedAt: now,
    ...overrides
  }
}
const ONLINE: CollabSessionState = {
  connection: 'online',
  synced: true,
  localReady: true,
  pendingChanges: false,
  role: 'owner',
  canEdit: true,
  user: { id: 'user-1', name: 'Mina', image: null, color: '#5B7F3A' },
  denied: null
}
const OFFLINE: CollabSessionState = { ...ONLINE, connection: 'offline', synced: false, role: null, user: null }

const world = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  state: null as unknown,
  people: [] as unknown[],
  versionListener: null as null | ((change: unknown) => void),
  historyProps: null as unknown,
  commentsListener: null as null | (() => void),
  commentsProps: null as unknown,
  comments: [] as unknown[],
  editor: null as unknown,
  session: {
    provider: {},
    onCommentsChange: (listener: () => void) => {
      world.commentsListener = listener
      return () => {
        world.commentsListener = null
      }
    },
    onVersionChange: (listener: (change: unknown) => void) => {
      world.versionListener = listener
      return () => {
        world.versionListener = null
      }
    }
  },
  sessionOptions: null as unknown,
  editorProps: null as unknown
}))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))
vi.mock('../../../common/components/go-link', () => ({
  GoLink: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  )
}))
vi.mock('../product-shell', () => ({
  useWorkspaceId: () => 'org-1',
  useProductUser: () => ({ id: 'user-1', name: 'Mina', email: 'mina@example.test', image: null }),
  ProductPage: (props: { heading?: ReactNode; actions?: ReactNode; children: ReactNode }) => (
    <div>
      <header>
        {props.heading}
        {props.actions}
      </header>
      {props.children}
    </div>
  )
}))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => world
}))
vi.mock('./use-collab-session', () => ({
  useCollabEndpoint: () => 'wss://app.example.test/collab',
  browserPersistence: () => () => null,
  useCollabSession: (options: unknown) => {
    world.sessionOptions = options
    return { session: world.state ? world.session : null, state: world.state }
  }
}))
vi.mock('./use-doc-view', async importOriginal => ({
  useAnchoredThreads: (await importOriginal<typeof import('./use-doc-view')>()).useAnchoredThreads,
  WORDS_PER_MINUTE: 250,
  useDocStats: () => ({ headings: [{ pos: 0, level: 1, text: 'Kyoto in 3 days' }], words: 501 }),
  usePresence: () => world.people
}))
vi.mock('./doc-editor', async () => {
  const { useEffect } = await import('react')
  return {
    DocEditor: (props: { editable: boolean; user: { name: string }; onEditor?: (editor: unknown) => void }) => {
      world.editorProps = props
      const { onEditor } = props
      // Hands the page a real editor when a test prepared one.
      useEffect(() => {
        if (world.editor) onEditor?.(world.editor)
      }, [onEditor])
      return <div data-testid="editor" data-editable={props.editable} data-user={props.user.name} />
    }
  }
})
vi.mock('./comments-panel', () => ({
  CommentsPanel: (props: { threads: unknown[] }) => {
    world.commentsProps = props
    return <div data-testid="comments" data-threads={props.threads.length} />
  }
}))
vi.mock('./version-history', () => ({
  VersionHistory: (props: { open: boolean }) => {
    world.historyProps = props
    return props.open ? <div data-testid="history" /> : null
  }
}))
vi.mock('./share-dialog', () => ({
  ShareDialog: ({ open }: { open: boolean }) => (open ? <div data-testid="share" /> : null)
}))

function renderDoc() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <DocPage docId={DOC_ID} />
    </QueryClientProvider>
  )
}
const refused = (status: number) => Object.assign(new Error('refused'), { response: { status } })
const status = () => screen.getByTestId('doc-status')
const title = () => screen.getByTestId('doc-title') as HTMLInputElement

beforeEach(() => {
  window.localStorage.clear()
  world.state = ONLINE
  world.people = [{ id: 'user-1', name: 'Mina', color: '#5B7F3A', image: null }]
  world.comments = []
  world.editor = null
  world.commentsProps = null
  world.get
    .mockReset()
    .mockImplementation(async (path: string) => (path.endsWith('/comments') ? { items: world.comments } : doc()))
  world.post.mockReset().mockResolvedValue({ token: 't' })
  world.patch.mockReset().mockImplementation(async (_: string, body: { title: string }) => ({
    id: DOC_ID,
    type: 'doc',
    title: body.title,
    projectId: null,
    source: 'upload',
    sourceUrl: null,
    sourceTitle: null,
    status: 'ready',
    mime: 'application/vnd.postfly.doc',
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
    updatedAt: now
  }))
})
afterEach(cleanup)

describe('@m1.2 P-2.4 document page', () => {
  it('M1.2-A1 opens the document with its title, status, people, outline and length', async () => {
    world.people = [
      { id: 'user-1', name: 'Mina', color: '#5B7F3A', image: null },
      { id: 'user-2', name: 'Leo', color: '#B5532E', image: 'https://cdn.example.test/leo.png' }
    ]
    renderDoc()
    await waitFor(() => expect(title().value).toBe('Kyoto in 3 days'))
    expect(screen.getByTestId('editor').dataset['editable']).toBe('true')
    expect(status().dataset['status']).toBe('saved')
    expect(status().textContent).toBe('product:doc.status.saved · product:doc.editing {"count":2}')
    expect(screen.getByTestId('doc-presence').querySelectorAll('li[data-user]')).toHaveLength(2)
    expect(screen.getByTestId('doc-outline').textContent).toContain('Kyoto in 3 days')
    expect(screen.getByTestId('doc-word-count').textContent).toBe(
      'product:doc.words {"count":501} · product:doc.readTime {"count":3}'
    )
    expect(world.get).toHaveBeenCalledWith(`/organizations/${ORG}/docs/${DOC_ID}`)
    expect(world.sessionOptions).toMatchObject({
      endpoint: 'wss://app.example.test/collab',
      documentName: `doc:${ORG}:${DOC_ID}`
    })
    // The page remembers the document so it can be reopened without a connection.
    await waitFor(() =>
      expect(JSON.parse(window.localStorage.getItem(MEMORY_KEY) ?? 'null')).toEqual({
        title: 'Kyoto in 3 days',
        role: 'owner'
      })
    )
  })

  it('asks the server for a collaboration token for this document', async () => {
    renderDoc()
    await (world.sessionOptions as { fetchToken(): Promise<unknown> }).fetchToken().catch(() => undefined)
    expect(world.post).toHaveBeenCalledWith(`/organizations/${ORG}/docs/${DOC_ID}/collab-token`)
  })

  it('shows progress while changes are on their way and while the connection is being made', async () => {
    world.state = { ...ONLINE, pendingChanges: true }
    const view = renderDoc()
    await waitFor(() => expect(status().dataset['status']).toBe('saving'))

    world.state = { ...ONLINE, connection: 'connecting', synced: false }
    view.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <DocPage docId={DOC_ID} />
      </QueryClientProvider>
    )
    expect(status().dataset['status']).toBe('connecting')
    // The text already on screen stays there through the reconnect.
    expect(screen.getByTestId('editor')).toBeTruthy()
  })

  it('waits for the text before showing the editor', () => {
    world.state = { ...ONLINE, connection: 'connecting', synced: false, localReady: false }
    renderDoc()
    expect(screen.queryByTestId('editor')).toBeNull()
    expect(screen.getByTestId('doc-surface').textContent).toBe('product:doc.loading')
  })

  it('renames the document on Enter and leaves it alone on Escape or an empty name', async () => {
    renderDoc()
    await waitFor(() => expect(title().value).toBe('Kyoto in 3 days'))

    fireEvent.change(title(), { target: { value: '  Kyoto guide ' } })
    fireEvent.blur(title())
    await waitFor(() =>
      expect(world.patch).toHaveBeenCalledWith(`/organizations/${ORG}/assets/${DOC_ID}`, { title: 'Kyoto guide' })
    )
    await waitFor(() => expect(title().value).toBe('Kyoto guide'))

    fireEvent.change(title(), { target: { value: 'Dropped' } })
    fireEvent.keyDown(title(), { key: 'Escape' })
    expect(title().value).toBe('Kyoto guide')
    fireEvent.change(title(), { target: { value: '   ' } })
    fireEvent.blur(title())
    expect(world.patch).toHaveBeenCalledTimes(1)
  })

  it('says so when the rename fails', async () => {
    world.patch.mockRejectedValue(new Error('offline'))
    renderDoc()
    await waitFor(() => expect(title().value).toBe('Kyoto in 3 days'))
    fireEvent.change(title(), { target: { value: 'Kyoto guide' } })
    fireEvent.blur(title())
    expect((await screen.findByRole('alert')).textContent).toBe('product:doc.renameFailed')
  })

  it('M1.2-A11 gives a viewer the text without the means to change it', async () => {
    world.state = { ...ONLINE, role: 'viewer', canEdit: false }
    world.get.mockResolvedValue(doc({ role: 'viewer' }))
    renderDoc()
    await waitFor(() => expect(title().value).toBe('Kyoto in 3 days'))
    expect(screen.getByTestId('editor').dataset['editable']).toBe('false')
    expect(title().readOnly).toBe(true)
    expect(status().textContent).toBe('product:doc.status.saved · product:doc.status.viewOnly')
  })

  it('opens the sharing dialog from the top bar', async () => {
    renderDoc()
    fireEvent.click(await screen.findByRole('button', { name: 'product:doc.share.button' }))
    expect(screen.getByTestId('share')).toBeTruthy()
  })

  it('M1.2-A5 opens the version history, which only an editor with a connection can change', async () => {
    renderDoc()
    fireEvent.click(await screen.findByRole('button', { name: 'product:doc.history.button' }))
    expect(screen.getByTestId('history')).toBeTruthy()
    expect(world.historyProps).toMatchObject({ docId: DOC_ID, canEdit: true, online: true, open: true })
    cleanup()

    world.state = { ...ONLINE, role: 'viewer', canEdit: false }
    world.get.mockResolvedValue(doc({ role: 'viewer' }))
    renderDoc()
    await waitFor(() => expect(status().textContent).toContain('product:doc.status.viewOnly'))
    expect(world.historyProps).toMatchObject({ canEdit: false, online: true, open: false })
    cleanup()

    window.localStorage.setItem(MEMORY_KEY, JSON.stringify({ title: 'Kyoto in 3 days', role: 'editor' }))
    world.state = OFFLINE
    renderDoc()
    await screen.findByTestId('editor')
    expect(world.historyProps).toMatchObject({ canEdit: true, online: false })
  })

  it('M1.2-A5 tells everyone in the document when an earlier version was put back, and by whom', async () => {
    world.people = [
      { id: 'user-1', name: 'Mina', color: '#5B7F3A', image: null },
      { id: 'user-2', name: 'Leo', color: '#B5532E', image: null }
    ]
    world.get.mockResolvedValue(
      doc({ members: [{ userId: 'user-3', name: 'Ada', email: 'ada@example.test', image: null, role: 'editor' }] })
    )
    renderDoc()
    await waitFor(() => expect(title().value).toBe('Kyoto in 3 days'))
    const changed = (change: string, userId: string | null) =>
      act(() => world.versionListener?.({ type: 'version.changed', change, snapshotId: 's', userId }))

    changed('saved', 'user-2')
    expect(screen.queryByTestId('doc-restored')).toBeNull()

    changed('restored', 'user-2')
    expect(screen.getByTestId('doc-restored').textContent).toContain('product:doc.history.restoredBy {"name":"Leo"}')
    // 不在场的人：从成员名单里找名字；找不到就不说是谁。
    changed('restored', 'user-3')
    expect(screen.getByTestId('doc-restored').textContent).toContain('product:doc.history.restoredBy {"name":"Ada"}')
    changed('restored', 'user-gone')
    expect(screen.getByTestId('doc-restored').textContent).toContain('product:doc.history.restoredBySomeone')
    changed('restored', 'user-1')
    expect(screen.getByTestId('doc-restored').textContent).toContain('product:doc.history.restoredByYou')

    fireEvent.click(screen.getByRole('button', { name: 'product:doc.history.dismiss' }))
    expect(screen.queryByTestId('doc-restored')).toBeNull()
  })

  function commentThread(overrides: Partial<DocCommentThread> = {}): DocCommentThread {
    return {
      id: THREAD,
      quote: 'the pagoda',
      status: 'open',
      detached: false,
      canResolve: true,
      canDelete: true,
      comments: [],
      createdAt: now,
      updatedAt: now,
      ...overrides
    }
  }
  const panel = () => world.commentsProps as CommentsPanelProps
  const commentsButton = () => screen.getByTestId('doc-comments-button')

  it('M1.2-A10 counts the open threads in the top bar and opens the comments from there', async () => {
    world.comments = [commentThread(), commentThread({ id: OTHER_THREAD, status: 'resolved' })]
    renderDoc()
    await waitFor(() => expect(commentsButton().textContent).toBe('1'))
    expect(world.get).toHaveBeenCalledWith(`/organizations/${ORG}/docs/${DOC_ID}/comments`)
    expect(screen.queryByTestId('comments')).toBeNull()
    // 只有进行中的线程在正文里高亮。
    const styles = screen.getByTestId('doc-comment-styles').textContent
    expect(styles).toContain(THREAD)
    expect(styles).not.toContain(OTHER_THREAD)

    fireEvent.click(commentsButton())
    expect(screen.getByTestId('comments').dataset['threads']).toBe('2')
    expect(panel()).toMatchObject({ docId: DOC_ID, draft: null, activeThreadId: null, anchored: null })
    act(() => panel().onClose())
    expect(screen.queryByTestId('comments')).toBeNull()
  })

  it('reads the comments again when someone in the document says they changed', async () => {
    renderDoc()
    await waitFor(() => expect(world.commentsListener).not.toBeNull())
    await waitFor(() => expect(world.get).toHaveBeenCalledWith(`/organizations/${ORG}/docs/${DOC_ID}/comments`))
    const reads = () => world.get.mock.calls.filter(([path]) => String(path).endsWith('/comments')).length
    const before = reads()
    world.comments = [commentThread()]
    act(() => world.commentsListener?.())
    await waitFor(() => expect(reads()).toBe(before + 1))
    await waitFor(() => expect(commentsButton().textContent).toBe('1'))
  })

  it('M1.2-A10 starts a comment on the selected text and marks where that text has moved to meanwhile', async () => {
    const editor = new Editor({ extensions: createDocExtensions(), content: '<p>Be at the pagoda by seven.</p>' })
    world.editor = editor
    renderDoc()
    await screen.findByTestId('editor')
    const props = () => world.editorProps as { onComment?: () => void }

    // 没有选中文字：不开始评论。
    act(() => props().onComment?.())
    expect(screen.queryByTestId('comments')).toBeNull()

    act(() => {
      editor.commands.setTextSelection({ from: 7, to: 17 })
    })
    act(() => props().onComment?.())
    expect(panel().draft).toEqual({ from: 7, to: 17, quote: 'the pagoda' })
    // 写评论的时候，别人在前面插入了文字。
    act(() => {
      editor.commands.insertContentAt(1, 'Please ')
    })
    act(() => panel().onStarted(THREAD))
    expect(panel().draft).toBeNull()
    const marked = (editor.getJSON().content?.[0]?.content ?? []).filter(node => node.marks?.length)
    expect(marked.map(node => ('text' in node ? node.text : null))).toEqual(['the pagoda'])
    await waitFor(() => expect(panel().anchored).toEqual(new Set([THREAD])))

    // 删除线程时，标记一并去掉；放弃草稿不动正文。
    act(() => props().onComment?.())
    act(() => panel().onDraftDiscarded())
    expect(panel().draft).toBeNull()
    act(() => panel().onRemoved(THREAD))
    expect(anchoredThreadIds(editor as TiptapEditor).size).toBe(0)
    editor.destroy()
  })

  it('opens the thread of marked text that is picked, and scrolls to the text of a thread picked in the panel', async () => {
    world.comments = [commentThread(), commentThread({ id: OTHER_THREAD, status: 'resolved' })]
    renderDoc()
    await waitFor(() => expect(commentsButton().textContent).toBe('1'))
    const surface = screen.getByTestId('doc-surface')
    const mark = (threadId: string) => {
      const span = document.createElement('span')
      span.setAttribute('data-comment-thread', threadId)
      span.scrollIntoView = vi.fn()
      surface.append(span)
      return span
    }
    // 已解决的线程在正文里不高亮，点它也不打开面板。
    fireEvent.click(mark(OTHER_THREAD))
    expect(screen.queryByTestId('comments')).toBeNull()
    const open = mark(THREAD)
    fireEvent.click(open)
    expect(panel().activeThreadId).toBe(THREAD)
    expect(screen.getByTestId('doc-comment-styles').textContent?.match(/\{/g)).toHaveLength(2)

    act(() => panel().onActivate(null))
    expect(panel().activeThreadId).toBeNull()
    act(() => panel().onActivate(THREAD))
    expect(open.scrollIntoView).toHaveBeenCalled()
  })

  it('offers no comment button in the text menu while offline', async () => {
    window.localStorage.setItem(MEMORY_KEY, JSON.stringify({ title: 'Kyoto in 3 days', role: 'editor' }))
    world.state = OFFLINE
    renderDoc()
    await screen.findByTestId('editor')
    expect((world.editorProps as { onComment?: unknown }).onComment).toBeUndefined()
  })

  it.each([
    [403, 'forbidden'],
    [404, 'not_found']
  ] as const)(
    'M1.2-A11 explains a %i instead of showing the editor, and forgets the document',
    async (code, problem) => {
      window.localStorage.setItem(MEMORY_KEY, JSON.stringify({ title: 'Kyoto in 3 days', role: 'editor' }))
      world.get.mockRejectedValue(refused(code))
      world.state = { ...ONLINE, synced: false, role: null }
      renderDoc()
      const view = await screen.findByTestId('doc-problem')
      expect(view.dataset['problem']).toBe(problem)
      expect(screen.queryByTestId('editor')).toBeNull()
      expect(screen.queryByTestId('doc-status')).toBeNull()
      expect(screen.queryByRole('button', { name: 'product:doc.share.button' })).toBeNull()
      await waitFor(() => expect(window.localStorage.getItem(MEMORY_KEY)).toBeNull())
    }
  )

  it('explains a connection the server refused and a document that sits in the trash', async () => {
    world.state = { ...ONLINE, synced: false, denied: 'rejected', canEdit: false }
    const first = renderDoc()
    expect((await screen.findByTestId('doc-problem')).dataset['problem']).toBe('rejected')
    first.unmount()

    world.state = ONLINE
    world.get.mockResolvedValue(doc({ deletedAt: now }))
    renderDoc()
    expect((await screen.findByTestId('doc-problem')).dataset['problem']).toBe('trashed')
  })

  it('M1.2-A2 M1.2-A3 reopens a remembered document offline and lets its editor keep writing', async () => {
    window.localStorage.setItem(MEMORY_KEY, JSON.stringify({ title: 'Kyoto in 3 days', role: 'editor' }))
    world.get.mockRejectedValue(new Error('network down'))
    world.state = OFFLINE
    renderDoc()
    await waitFor(() => expect(screen.getByTestId('editor').dataset['editable']).toBe('true'))
    expect(title().value).toBe('Kyoto in 3 days')
    expect(status().dataset['status']).toBe('offline')
    // The name cannot be changed without the server, and the caret falls back to the signed-in person.
    expect(title().readOnly).toBe(true)
    expect(screen.getByTestId('editor').dataset['user']).toBe('Mina')
  })

  it('keeps a remembered viewer read-only offline', async () => {
    window.localStorage.setItem(MEMORY_KEY, JSON.stringify({ title: 'Kyoto in 3 days', role: 'viewer' }))
    world.get.mockRejectedValue(new Error('network down'))
    world.state = OFFLINE
    renderDoc()
    await waitFor(() => expect(screen.getByTestId('editor').dataset['editable']).toBe('false'))
  })

  it('says a document never opened on this device is not available offline', async () => {
    world.get.mockRejectedValue(new Error('network down'))
    world.state = OFFLINE
    renderDoc()
    expect((await screen.findByTestId('doc-problem')).dataset['problem']).toBe('unavailable')
  })

  it('scrolls to a heading picked in the outline', async () => {
    renderDoc()
    await waitFor(() => expect(screen.getByTestId('editor')).toBeTruthy())
    const target = document.createElement('h1')
    const scrollIntoView = vi.fn()
    target.scrollIntoView = scrollIntoView
    const onEditor = (world.editorProps as { onEditor(editor: unknown): void }).onEditor
    act(() =>
      onEditor({
        view: { nodeDOM: (pos: number) => (pos === 0 ? target : null) },
        state: { doc: { descendants: vi.fn() } },
        on: vi.fn(),
        off: vi.fn()
      })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Kyoto in 3 days' }))
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
  })

  it('sizes the title field by what the characters take up', () => {
    expect(titleColumns('')).toBe(5)
    expect(titleColumns('Kyoto in 3 days')).toBe(16)
    expect(titleColumns('京都三日游攻略指南')).toBe(19)
  })
})
