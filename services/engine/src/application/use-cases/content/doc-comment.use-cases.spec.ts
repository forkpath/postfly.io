import type { ContentScope } from './content-access'
import type { DocWorkspaceRole } from '@libs/asset-contract'
import type {
  DocCommentRecord,
  DocCommentRepository,
  DocCommentThreadRecord,
  DocMemberProfile,
  DocRecord
} from '~/domain/content/content.ports'

import { describe, expect, it, vi } from 'vitest'

import { DOC_COMMENT_REPLY_LIMIT, DOC_COMMENT_THREAD_LIMIT } from '@libs/asset-contract'

import { ContentError } from '~/domain/content/content.error'

import { DocCommentUseCases } from './doc-comment.use-cases'

const now = new Date('2026-12-18T12:00:00.000Z')
const DOC = '00000000-0000-4000-8000-0000000000d1'
const THREAD = '00000000-0000-4000-8000-0000000000a1'
const owner: ContentScope = { userId: 'user-owner', organizationId: 'org-1' }
const editor: ContentScope = { userId: 'user-editor', organizationId: 'org-1' }
const viewer: ContentScope = { userId: 'user-viewer', organizationId: 'org-1' }
const elsewhere: ContentScope = { userId: 'user-owner', organizationId: 'org-2' }
const outsider: ContentScope = { userId: 'user-outsider', organizationId: 'org-1' }

async function reason(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    if (error instanceof ContentError) return `${error.code}:${error.reason}`
    throw error
  }
  throw new Error('Expected a ContentError')
}

/** One document in org-1; comments that, like the database, only answer for the organization and document asked for. */
function harness(workspaceRole: DocWorkspaceRole = 'viewer') {
  let counter = 0
  const people: Record<string, string[]> = {
    'org-1': ['user-owner', 'user-editor', 'user-viewer'],
    'org-2': ['user-owner']
  }
  const state = { deletedAt: null as Date | null }
  const threads = new Map<string, DocCommentThreadRecord>()
  const docs = {
    find: vi.fn(async (organizationId: string, id: string) =>
      organizationId === 'org-1' && id === DOC
        ? ({
            asset: { id: DOC, deletedAt: state.deletedAt },
            doc: {
              id: DOC,
              organizationId,
              workspaceRole,
              wordCount: 0,
              contentUpdatedAt: null,
              members: [
                { userId: 'user-owner', role: 'owner' },
                { userId: 'user-editor', role: 'editor' }
              ],
              createdAt: now,
              updatedAt: now
            }
          } as unknown as DocRecord)
        : null
    ),
    profiles: vi.fn(
      async (organizationId: string, userIds: string[]): Promise<DocMemberProfile[]> =>
        userIds
          .filter(userId => people[organizationId]?.includes(userId))
          .map(userId => ({ userId, name: userId.replace('user-', ''), email: `${userId}@example.test`, image: null }))
    )
  }
  const own = (organizationId: string, docId: string, threadId: string) => {
    const thread = threads.get(threadId)
    return thread && thread.organizationId === organizationId && thread.docId === docId ? thread : null
  }
  const comments: DocCommentRepository = {
    list: vi.fn(async (organizationId, docId, limit) =>
      [...threads.values()].filter(thread => own(organizationId, docId, thread.id)).slice(0, limit)
    ),
    find: vi.fn(async (organizationId, docId, threadId) => own(organizationId, docId, threadId)),
    create: vi.fn(async (thread, limit) => {
      if (threads.has(thread.id)) return 'duplicate'
      if (threads.size >= limit) return 'limit'
      threads.set(thread.id, thread)
      return 'created'
    }),
    addComment: vi.fn(async (target, comment: DocCommentRecord, limit) => {
      const thread = own(target.organizationId, target.docId, target.threadId)
      if (!thread) return 'missing'
      if (thread.comments.length >= limit) return 'limit'
      threads.set(thread.id, { ...thread, comments: [...thread.comments, comment], updatedAt: comment.createdAt })
      return 'added'
    }),
    setStatus: vi.fn(async (target, change) => {
      const thread = own(target.organizationId, target.docId, target.threadId)
      if (!thread) return false
      threads.set(thread.id, { ...thread, status: change.status })
      return true
    }),
    remove: vi.fn(async target => threads.delete(own(target.organizationId, target.docId, target.threadId)?.id ?? ''))
  }
  const access = {
    authorize: vi.fn(async (scope: ContentScope) => {
      if (!people[scope.organizationId]?.includes(scope.userId)) throw new ContentError('forbidden')
    })
  }
  const useCases = new DocCommentUseCases(
    docs,
    comments,
    access,
    () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    () => now
  )
  const start = (scope: ContentScope = editor, id = THREAD) =>
    useCases.start(scope, DOC, { id, quote: 'the pagoda at dawn', body: 'Is 7 a.m. early enough?' })
  return { useCases, comments, threads, people, state, start }
}

describe('@m1.2 P-2.4 DocCommentUseCases', () => {
  it('starts a thread on a stretch of text with its first comment', async () => {
    const { start, threads } = harness()
    const thread = await start()
    expect(thread).toEqual({
      id: THREAD,
      quote: 'the pagoda at dawn',
      status: 'open',
      detached: false,
      canResolve: true,
      canDelete: true,
      comments: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          author: { id: 'user-editor', name: 'editor', image: null },
          mine: true,
          body: 'Is 7 a.m. early enough?',
          createdAt: now
        }
      ],
      createdAt: now,
      updatedAt: now
    })
    expect(threads.get(THREAD)).toMatchObject({ docId: DOC, organizationId: 'org-1', authorId: 'user-editor' })
  })

  it('M1.2-A11 takes someone who can edit to start a thread, because that marks the text', async () => {
    const { start, comments } = harness()
    expect(await reason(() => start(viewer))).toBe('forbidden:doc_read_only')
    expect(comments.create).not.toHaveBeenCalled()
  })

  it('refuses a thread id that is taken, and a document that is full', async () => {
    const { start, comments } = harness()
    await start()
    expect(await reason(() => start(owner))).toBe('conflict:comment_thread_exists')
    vi.mocked(comments.create).mockResolvedValueOnce('limit')
    expect(await reason(() => start(owner, '00000000-0000-4000-8000-0000000000a2'))).toBe(
      'conflict:comment_thread_limit'
    )
    expect(comments.create).toHaveBeenLastCalledWith(expect.anything(), DOC_COMMENT_THREAD_LIMIT)
  })

  it('lets everyone who can open the document read and reply, each seeing what they may do', async () => {
    const { useCases, start } = harness()
    await start()
    const replied = await useCases.reply(viewer, DOC, THREAD, 'Sunrise is at 6:50.')
    expect(replied.comments.map(comment => [comment.author?.name, comment.mine, comment.body])).toEqual([
      ['editor', false, 'Is 7 a.m. early enough?'],
      ['viewer', true, 'Sunrise is at 6:50.']
    ])
    expect(replied).toMatchObject({ canResolve: false, canDelete: false })

    const [forOwner] = await useCases.list(owner, DOC)
    expect(forOwner).toMatchObject({ canResolve: true, canDelete: true })
    expect(forOwner?.comments.every(comment => !comment.mine)).toBe(true)
  })

  it('stops a thread that is full and answers not found for one that is gone', async () => {
    const { useCases, start, comments } = harness()
    await start()
    vi.mocked(comments.addComment).mockResolvedValueOnce('limit')
    expect(await reason(() => useCases.reply(owner, DOC, THREAD, 'One more'))).toBe('conflict:comment_reply_limit')
    expect(comments.addComment).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), DOC_COMMENT_REPLY_LIMIT)
    expect(await reason(() => useCases.reply(owner, DOC, '00000000-0000-4000-8000-0000000000ff', 'Hi'))).toBe(
      'not_found:not_found'
    )
  })

  it('resolves and reopens for people who can edit and for whoever started the thread', async () => {
    const { useCases, start, comments } = harness('editor')
    // 工作区默认可编辑时，没被单独加进来的成员也是编辑者。
    await start(viewer)
    expect((await useCases.setStatus(owner, DOC, THREAD, 'resolved')).status).toBe('resolved')
    expect((await useCases.setStatus(viewer, DOC, THREAD, 'open')).status).toBe('open')
    // 已经是这个状态：不再写一次。
    vi.mocked(comments.setStatus).mockClear()
    expect((await useCases.setStatus(editor, DOC, THREAD, 'open')).status).toBe('open')
    expect(comments.setStatus).not.toHaveBeenCalled()
  })

  it('M1.2-A11 keeps a viewer from resolving or deleting threads other people started', async () => {
    const { useCases, start, threads } = harness()
    await start(editor)
    expect(await reason(() => useCases.setStatus(viewer, DOC, THREAD, 'resolved'))).toBe('forbidden:comment_not_yours')
    expect(await reason(() => useCases.remove(viewer, DOC, THREAD))).toBe('forbidden:comment_not_yours')
    expect(threads.get(THREAD)?.status).toBe('open')
  })

  it('lets whoever started a thread, and the owner of the document, delete it', async () => {
    const { useCases, start, threads } = harness()
    await start(editor)
    await start(owner, '00000000-0000-4000-8000-0000000000a2')
    // 另一位编辑者不能删别人的线程。
    expect(await reason(() => useCases.remove(editor, DOC, '00000000-0000-4000-8000-0000000000a2'))).toBe(
      'forbidden:comment_not_yours'
    )
    await useCases.remove(editor, DOC, THREAD)
    await useCases.remove(owner, DOC, '00000000-0000-4000-8000-0000000000a2')
    expect(threads.size).toBe(0)
    expect(await reason(() => useCases.remove(owner, DOC, THREAD))).toBe('not_found:not_found')
  })

  it('shows a thread as detached once its text is gone, and hides people who have left', async () => {
    const { useCases, start, threads, people } = harness()
    await start()
    threads.set(THREAD, { ...(threads.get(THREAD) as DocCommentThreadRecord), detachedAt: now })
    people['org-1'] = ['user-owner', 'user-viewer']
    const [thread] = await useCases.list(owner, DOC)
    expect(thread).toMatchObject({ detached: true })
    expect(thread?.comments[0]?.author).toBeNull()
  })

  it('M1.2-A11 keeps other organizations and non-members out of every call', async () => {
    const { useCases, start, comments } = harness()
    await start()
    const calls: Array<(scope: ContentScope) => Promise<unknown>> = [
      scope => useCases.list(scope, DOC),
      scope => useCases.start(scope, DOC, { id: '00000000-0000-4000-8000-0000000000a3', quote: 'q', body: 'b' }),
      scope => useCases.reply(scope, DOC, THREAD, 'b'),
      scope => useCases.setStatus(scope, DOC, THREAD, 'resolved'),
      scope => useCases.remove(scope, DOC, THREAD)
    ]
    for (const call of calls) {
      // 同一个人在另一个组织里：找不到这篇文档；不在组织里的人：一律拒绝。
      expect(await reason(() => call(elsewhere))).toBe('not_found:not_found')
      expect(await reason(() => call(outsider))).toBe('forbidden:forbidden')
    }
    expect(comments.create).toHaveBeenCalledTimes(1)
    expect(comments.addComment).not.toHaveBeenCalled()
    expect(comments.setStatus).not.toHaveBeenCalled()
    expect(comments.remove).not.toHaveBeenCalled()
  })

  it('reads comments of a document in the trash but changes nothing there', async () => {
    const { useCases, start, state } = harness()
    await start()
    state.deletedAt = now
    expect(await useCases.list(owner, DOC)).toHaveLength(1)
    expect(await reason(() => useCases.reply(owner, DOC, THREAD, 'b'))).toBe('conflict:asset_in_trash')
    expect(await reason(() => useCases.setStatus(owner, DOC, THREAD, 'resolved'))).toBe('conflict:asset_in_trash')
  })
})
