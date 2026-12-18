import type { ContentAccess, ContentScope } from './content-access'
import type { DocCommentStatus } from '@libs/asset-contract'
import type {
  DocCommentRecord,
  DocCommentRepository,
  DocCommentThreadRecord,
  DocMemberProfile,
  DocRepository
} from '~/domain/content/content.ports'

import { DOC_COMMENT_REPLY_LIMIT, DOC_COMMENT_THREAD_LIMIT } from '@libs/asset-contract'

import { ContentError } from '~/domain/content/content.error'
import { Doc } from '~/domain/content/doc.entity'

type CommentAuthor = { id: string; name: string; image: string | null } | null

export interface DocCommentView {
  id: string
  author: CommentAuthor
  mine: boolean
  body: string
  createdAt: Date
}

/** A thread as the person asking sees it, with what they may do to it. */
export interface DocCommentThreadView {
  id: string
  quote: string
  status: DocCommentStatus
  detached: boolean
  canResolve: boolean
  canDelete: boolean
  comments: DocCommentView[]
  createdAt: Date
  updatedAt: Date
}

interface Standing {
  userId: string
  canEdit: boolean
  owner: boolean
}

/**
 * Comment threads on documents. Everyone who can open a document reads its comments and may reply.
 * Starting a thread marks the text, so it takes someone who can edit. A thread is resolved or
 * reopened by people who can edit and by whoever started it, and deleted by whoever started it or
 * by the document's owner.
 */
export class DocCommentUseCases {
  constructor(
    private readonly docs: Pick<DocRepository, 'find' | 'profiles'>,
    private readonly comments: DocCommentRepository,
    private readonly access: ContentAccess,
    private readonly newId: () => string,
    private readonly now: () => Date
  ) {}

  async list(scope: ContentScope, docId: string): Promise<DocCommentThreadView[]> {
    const standing = await this.standing(scope, docId, 'read')
    const threads = await this.comments.list(scope.organizationId, docId, DOC_COMMENT_THREAD_LIMIT)
    return this.present(scope, standing, threads)
  }

  async start(
    scope: ContentScope,
    docId: string,
    input: { id: string; quote: string; body: string }
  ): Promise<DocCommentThreadView> {
    const standing = await this.standing(scope, docId, 'write')
    if (!standing.canEdit) throw new ContentError('forbidden', 'doc_read_only')
    const at = this.now()
    const thread: DocCommentThreadRecord = {
      id: input.id,
      docId,
      organizationId: scope.organizationId,
      authorId: scope.userId,
      quote: input.quote,
      status: 'open',
      detachedAt: null,
      comments: [{ id: this.newId(), authorId: scope.userId, body: input.body, createdAt: at }],
      createdAt: at,
      updatedAt: at
    }
    const outcome = await this.comments.create(thread, DOC_COMMENT_THREAD_LIMIT)
    if (outcome === 'duplicate') throw new ContentError('conflict', 'comment_thread_exists')
    if (outcome === 'limit') throw new ContentError('conflict', 'comment_thread_limit')
    return this.one(scope, standing, thread)
  }

  async reply(scope: ContentScope, docId: string, threadId: string, body: string): Promise<DocCommentThreadView> {
    const standing = await this.standing(scope, docId, 'write')
    const comment: DocCommentRecord = { id: this.newId(), authorId: scope.userId, body, createdAt: this.now() }
    const target = { organizationId: scope.organizationId, docId, threadId }
    const outcome = await this.comments.addComment(target, comment, DOC_COMMENT_REPLY_LIMIT)
    if (outcome === 'missing') throw new ContentError('not_found')
    if (outcome === 'limit') throw new ContentError('conflict', 'comment_reply_limit')
    return this.one(scope, standing, await this.thread(scope, docId, threadId))
  }

  async setStatus(
    scope: ContentScope,
    docId: string,
    threadId: string,
    status: DocCommentStatus
  ): Promise<DocCommentThreadView> {
    const standing = await this.standing(scope, docId, 'write')
    const thread = await this.thread(scope, docId, threadId)
    if (!canResolve(standing, thread)) throw new ContentError('forbidden', 'comment_not_yours')
    if (thread.status !== status) {
      const target = { organizationId: scope.organizationId, docId, threadId }
      const changed = await this.comments.setStatus(target, { status, userId: scope.userId, at: this.now() })
      if (!changed) throw new ContentError('not_found')
    }
    return this.one(scope, standing, { ...thread, status })
  }

  async remove(scope: ContentScope, docId: string, threadId: string): Promise<void> {
    const standing = await this.standing(scope, docId, 'write')
    const thread = await this.thread(scope, docId, threadId)
    if (!canDelete(standing, thread)) throw new ContentError('forbidden', 'comment_not_yours')
    await this.comments.remove({ organizationId: scope.organizationId, docId, threadId })
  }

  /** Checks membership of the organization, finds the document there and reads the person's role on it. */
  private async standing(scope: ContentScope, docId: string, mode: 'read' | 'write'): Promise<Standing> {
    await this.access.authorize(scope, mode)
    const record = await this.docs.find(scope.organizationId, docId)
    if (!record) throw new ContentError('not_found')
    if (mode === 'write' && record.asset.deletedAt) throw new ContentError('conflict', 'asset_in_trash')
    const role = Doc.restore(record.doc).roleOf(scope.userId)
    return { userId: scope.userId, canEdit: role !== 'viewer', owner: role === 'owner' }
  }

  private async thread(scope: ContentScope, docId: string, threadId: string): Promise<DocCommentThreadRecord> {
    const thread = await this.comments.find(scope.organizationId, docId, threadId)
    if (!thread) throw new ContentError('not_found')
    return thread
  }

  private async one(
    scope: ContentScope,
    standing: Standing,
    thread: DocCommentThreadRecord
  ): Promise<DocCommentThreadView> {
    return (await this.present(scope, standing, [thread]))[0] as DocCommentThreadView
  }

  private async present(
    scope: ContentScope,
    standing: Standing,
    threads: DocCommentThreadRecord[]
  ): Promise<DocCommentThreadView[]> {
    const authorIds = new Set(threads.flatMap(thread => thread.comments.map(comment => comment.authorId)))
    const profiles = await this.docs.profiles(scope.organizationId, [...authorIds])
    const people = new Map(profiles.map(profile => [profile.userId, authorOf(profile)]))
    return threads.map(thread => ({
      id: thread.id,
      quote: thread.quote,
      status: thread.status,
      detached: thread.detachedAt !== null,
      canResolve: canResolve(standing, thread),
      canDelete: canDelete(standing, thread),
      comments: thread.comments.map(comment => ({
        id: comment.id,
        author: people.get(comment.authorId) ?? null,
        mine: comment.authorId === standing.userId,
        body: comment.body,
        createdAt: comment.createdAt
      })),
      createdAt: thread.createdAt,
      updatedAt: thread.updatedAt
    }))
  }
}

function authorOf(profile: DocMemberProfile): NonNullable<CommentAuthor> {
  return { id: profile.userId, name: profile.name, image: profile.image }
}

function canResolve(standing: Standing, thread: DocCommentThreadRecord): boolean {
  return standing.canEdit || thread.authorId === standing.userId
}

function canDelete(standing: Standing, thread: DocCommentThreadRecord): boolean {
  return standing.owner || thread.authorId === standing.userId
}
