'use client'

import type { CollabSession } from './collab-session'
import type { CommentRange } from './comment-anchors'
import type { DocCommentThread, ListDocCommentThreadsRes } from '@libs/asset-contract'

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { docCommentMutations, docKeys, useApiClient } from '@libs/api-client'
import { DOC_COMMENT_BODY_MAX_LENGTH } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Avatar, AvatarFallback, AvatarImage, Button, Icons } from '@libs/ui-web'

import { useWorkspaceId } from '../product-shell'

export interface CommentDraft extends CommentRange {
  quote: string
}

export interface CommentsPanelProps {
  docId: string
  session: CollabSession | null
  threads: DocCommentThread[]
  /** Ids of the threads whose marked text is in the document right now; null before the text is on screen. */
  anchored: Set<string> | null
  loading: boolean
  failed: boolean
  /** The text picked for a new thread, while its first comment is being written. */
  draft: CommentDraft | null
  activeThreadId: string | null
  onActivate(threadId: string | null): void
  /** Marks the drafted text with the id of the thread that was just stored. */
  onStarted(threadId: string): void
  onDraftDiscarded(): void
  /** Takes a deleted thread's mark off the text. */
  onRemoved(threadId: string): void
  onClose(): void
  /** Replaceable in tests. */
  newId?: () => string
}

type Filter = 'open' | 'resolved'

/**
 * The conversations about the text. A thread hangs on a stretch of text; when that text is deleted
 * the thread stays, shown as detached, so nothing said is lost.
 */
export function CommentsPanel({
  docId,
  session,
  threads,
  anchored,
  loading,
  failed,
  draft,
  activeThreadId,
  onActivate,
  onStarted,
  onDraftDiscarded,
  onRemoved,
  onClose,
  newId = () => crypto.randomUUID()
}: CommentsPanelProps) {
  const { t, i18n } = useTranslation(['product'])
  const api = useApiClient()
  const client = useQueryClient()
  const organizationId = useWorkspaceId()
  const scope = { organizationId, id: docId }
  const key = docKeys.comments(organizationId, docId)
  const [filter, setFilter] = useState<Filter>('open')
  const when = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })

  /** Puts the stored thread into the list on screen and tells the others in the document. */
  const settle = (update: (items: DocCommentThread[]) => DocCommentThread[]) => {
    client.setQueryData<ListDocCommentThreadsRes>(key, current => ({ items: update(current?.items ?? []) }))
    session?.announceComments()
  }
  const replace = (thread: DocCommentThread) =>
    settle(items =>
      items.some(item => item.id === thread.id)
        ? items.map(item => (item.id === thread.id ? thread : item))
        : [...items, thread]
    )

  const start = useMutation(
    docCommentMutations.start.options(api, scope, {
      onSuccess: thread => {
        replace(thread)
        onStarted(thread.id)
        setFilter('open')
        onActivate(thread.id)
      }
    })
  )
  const reply = useMutation(docCommentMutations.reply.options(api, scope, { onSuccess: replace }))
  const setStatus = useMutation(
    docCommentMutations.setStatus.options(api, scope, {
      onSuccess: thread => {
        replace(thread)
        // A thread that changed lists is put down, so the list on screen stays the one being read.
        if (activeThreadId === thread.id) onActivate(null)
      }
    })
  )
  const remove = useMutation(
    docCommentMutations.remove.options(api, scope, {
      onSuccess: (_, { threadId }) => {
        settle(items => items.filter(item => item.id !== threadId))
        onRemoved(threadId)
        if (activeThreadId === threadId) onActivate(null)
      }
    })
  )
  const failedChange = start.isError || reply.isError || setStatus.isError || remove.isError

  const counts = { open: 0, resolved: 0 }
  for (const thread of threads) counts[thread.status] += 1
  const shown = threads.filter(thread => thread.status === filter)

  // Picking marked text in the document shows its thread, whichever list it is in.
  const activeStatus = threads.find(thread => thread.id === activeThreadId)?.status
  const followed = useRef<string | null>(null)
  useEffect(() => {
    if (activeThreadId === followed.current) return
    followed.current = activeStatus ? activeThreadId : null
    if (activeStatus) setFilter(activeStatus)
  }, [activeThreadId, activeStatus])

  return (
    <aside
      className="glass flex w-80 shrink-0 flex-col gap-3 rounded-[20px] p-4 max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:shadow-xl"
      aria-label={t('product:doc.comments.title')}
      data-testid="doc-comments"
    >
      <header className="flex items-center gap-2">
        <h2 className="text-foreground flex-1 text-sm font-semibold">{t('product:doc.comments.title')}</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-full"
          aria-label={t('product:doc.comments.close')}
          onClick={onClose}
        >
          <Icons.X className="size-4" />
        </Button>
      </header>
      <div className="flex gap-1" role="tablist" aria-label={t('product:doc.comments.filter')}>
        {(['open', 'resolved'] as const).map(value => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={filter === value}
            data-testid={`doc-comments-${value}`}
            onClick={() => setFilter(value)}
            className={cn(
              'text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-full px-3 py-1 text-xs font-medium outline-none focus-visible:ring-2',
              filter === value && 'bg-glass-strong text-foreground'
            )}
          >
            {t(`product:doc.comments.${value}`, { n: counts[value] })}
          </button>
        ))}
      </div>

      {draft ? (
        <section className="glass-thin flex flex-col gap-2 rounded-[14px] p-3" data-testid="doc-comment-draft">
          <Quote text={draft.quote} />
          <Composer
            label={t('product:doc.comments.write')}
            placeholder={t('product:doc.comments.writePlaceholder')}
            submit={t('product:doc.comments.comment')}
            cancel={t('product:doc.comments.cancel')}
            pending={start.isPending}
            autoFocus
            onCancel={onDraftDiscarded}
            onSubmit={body => start.mutateAsync({ id: newId(), quote: draft.quote, body })}
          />
        </section>
      ) : null}
      {failedChange ? (
        <p className="text-destructive text-sm" role="alert" data-testid="doc-comments-error">
          {t('product:doc.comments.failed')}
        </p>
      ) : null}

      {failed ? (
        <p className="text-destructive text-sm" role="alert">
          {t('product:doc.comments.loadFailed')}
        </p>
      ) : loading ? (
        <p className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
          <Icons.Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
          {t('product:doc.loading')}
        </p>
      ) : shown.length === 0 ? (
        draft ? null : (
          <p className="text-muted-foreground text-sm text-pretty">{t(`product:doc.comments.empty.${filter}`)}</p>
        )
      ) : (
        <ol className="-mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 pb-1">
          {shown.map(thread => (
            <Thread
              key={thread.id}
              thread={thread}
              detached={anchored ? !anchored.has(thread.id) : thread.detached}
              active={thread.id === activeThreadId}
              when={when}
              busy={reply.isPending || setStatus.isPending || remove.isPending}
              onActivate={() => onActivate(thread.id)}
              onReply={body => reply.mutateAsync({ threadId: thread.id, body })}
              onStatus={status => setStatus.mutate({ threadId: thread.id, status })}
              onRemove={() => remove.mutate({ threadId: thread.id })}
            />
          ))}
        </ol>
      )}
    </aside>
  )
}

function Quote({ text }: { text: string }) {
  return (
    <blockquote className="border-primary/50 text-muted-foreground line-clamp-2 border-l-2 pl-2 text-xs italic">
      {text}
    </blockquote>
  )
}

function Thread({
  thread,
  detached,
  active,
  when,
  busy,
  onActivate,
  onReply,
  onStatus,
  onRemove
}: {
  thread: DocCommentThread
  detached: boolean
  active: boolean
  when: Intl.DateTimeFormat
  busy: boolean
  onActivate(): void
  onReply(body: string): Promise<unknown>
  onStatus(status: DocCommentThread['status']): void
  onRemove(): void
}) {
  const { t } = useTranslation(['product'])
  const [deleting, setDeleting] = useState(false)
  const element = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (active) element.current?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  return (
    <li
      ref={element}
      data-testid="doc-comment-thread"
      data-thread={thread.id}
      data-active={active}
      data-detached={detached}
      className={cn(
        'glass-thin flex flex-col gap-2 rounded-[14px] p-3 outline-none',
        active && 'ring-primary/60 ring-2'
      )}
    >
      <button
        type="button"
        className="focus-visible:ring-ring flex flex-col gap-1 rounded-md text-left outline-none focus-visible:ring-2"
        aria-label={t('product:doc.comments.show', { quote: thread.quote })}
        onClick={onActivate}
      >
        <Quote text={thread.quote} />
        {detached ? (
          <span
            className="text-muted-foreground flex items-center gap-1 text-[11px]"
            data-testid="doc-comment-detached"
          >
            <Icons.Link className="size-3" />
            {t('product:doc.comments.detached')}
          </span>
        ) : null}
      </button>
      <ol className="flex flex-col gap-2">
        {thread.comments.map(comment => {
          const name = comment.author?.name || t('product:doc.comments.formerMember')
          return (
            <li key={comment.id} className="flex gap-2" data-testid="doc-comment">
              <Avatar className="size-6 shrink-0">
                {comment.author?.image ? <AvatarImage src={comment.author.image} alt="" /> : null}
                <AvatarFallback>{name.trim().charAt(0).toUpperCase() || '?'}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="text-xs">
                  <span className="text-foreground font-medium">{name}</span>{' '}
                  <time className="text-muted-foreground" dateTime={comment.createdAt}>
                    {when.format(new Date(comment.createdAt))}
                  </time>
                </p>
                <p className="text-foreground text-sm break-words whitespace-pre-wrap">{comment.body}</p>
              </div>
            </li>
          )
        })}
      </ol>
      {active && thread.status === 'open' ? (
        <Composer
          label={t('product:doc.comments.reply')}
          placeholder={t('product:doc.comments.replyPlaceholder')}
          submit={t('product:doc.comments.reply')}
          pending={busy}
          onSubmit={onReply}
        />
      ) : null}
      {thread.canResolve || thread.canDelete ? (
        <div className="flex items-center justify-end gap-1">
          {deleting ? (
            <>
              <span className="text-muted-foreground flex-1 text-xs">{t('product:doc.comments.deleteConfirm')}</span>
              <Button variant="ghost" size="sm" onClick={() => setDeleting(false)}>
                {t('product:doc.comments.cancel')}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={busy}
                data-testid="doc-comment-delete-confirm"
                onClick={onRemove}
              >
                {t('product:doc.comments.delete')}
              </Button>
            </>
          ) : (
            <>
              {thread.canDelete ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  data-testid="doc-comment-delete"
                  onClick={() => setDeleting(true)}
                >
                  {t('product:doc.comments.delete')}
                </Button>
              ) : null}
              {thread.canResolve ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  data-testid="doc-comment-resolve"
                  onClick={() => onStatus(thread.status === 'open' ? 'resolved' : 'open')}
                >
                  <Icons.Check className="size-4" />
                  {t(thread.status === 'open' ? 'product:doc.comments.resolve' : 'product:doc.comments.reopen')}
                </Button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </li>
  )
}

function Composer({
  label,
  placeholder,
  submit,
  cancel,
  pending,
  autoFocus,
  onSubmit,
  onCancel
}: {
  label: string
  placeholder: string
  submit: string
  cancel?: string
  pending: boolean
  autoFocus?: boolean
  onSubmit(body: string): unknown
  onCancel?(): void
}) {
  const [body, setBody] = useState('')
  const text = body.trim()
  const send = async () => {
    if (!text || pending) return
    try {
      await onSubmit(text)
      setBody('')
    } catch {
      // The panel shows the failure; what was written stays so it can be sent again.
    }
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={event => {
        event.preventDefault()
        void send()
      }}
    >
      <textarea
        value={body}
        rows={2}
        maxLength={DOC_COMMENT_BODY_MAX_LENGTH}
        aria-label={label}
        placeholder={placeholder}
        autoFocus={autoFocus}
        data-testid="doc-comment-input"
        className="border-input focus-visible:ring-ring bg-background/60 text-foreground placeholder:text-muted-foreground w-full resize-none rounded-[10px] border px-2.5 py-2 text-sm outline-none focus-visible:ring-2"
        onChange={event => setBody(event.target.value)}
        onKeyDown={event => {
          // Enter sends, Shift+Enter starts a new line; an input method composing text keeps its Enter.
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void send()
          }
        }}
      />
      <div className="flex justify-end gap-2">
        {cancel && onCancel ? (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            {cancel}
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={!text || pending} data-testid="doc-comment-send">
          {submit}
        </Button>
      </div>
    </form>
  )
}
