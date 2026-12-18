'use client'

import type { CommentRange } from './comment-anchors'
import type { CommentDraft } from './comments-panel'
import type { DocPerson, DocStats } from './use-doc-view'
import type { CollabToken, Doc } from '@libs/asset-contract'
import type { Editor } from '@tiptap/react'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { contentKeys, contentMutations, docKeys, docQueries, docRequests, useApiClient } from '@libs/api-client'
import { ASSET_TITLE_MAX_LENGTH, collabColor, collabDocumentName } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Avatar, AvatarFallback, AvatarImage, Button, Icons } from '@libs/ui-web'

import { GoLink } from '../../../common/components/go-link'
import { pathsConfig } from '../../../config/paths'
import { ProductPage, useProductUser, useWorkspaceId } from '../product-shell'
import { denialOf } from './collab-session'
import {
  anchorThread,
  commentHighlightCss,
  scrollToThread,
  selectedCommentRange,
  threadAtTarget,
  unanchorThread
} from './comment-anchors'
import { CommentsPanel } from './comments-panel'
import { DocEditor } from './doc-editor'
import { forgetDocMemory, readDocMemory, writeDocMemory } from './doc-memory'
import { ShareDialog } from './share-dialog'
import { browserPersistence, useCollabEndpoint, useCollabSession } from './use-collab-session'
import { useAnchoredThreads, useDocStats, usePresence, WORDS_PER_MINUTE } from './use-doc-view'
import { VersionHistory } from './version-history'

/** How often the title, role and sharing are read again while the document is open. */
export const DOC_META_REFETCH_MS = 20_000
/** How many faces the top bar shows before it switches to "+N". */
export const DOC_PRESENCE_LIMIT = 4
/** How often the comments are read again when nobody announced a change. */
export const DOC_COMMENTS_REFETCH_MS = 30_000

export type DocProblem = 'forbidden' | 'not_found' | 'rejected' | 'trashed' | 'unavailable'
export type DocStatus = 'connecting' | 'offline' | 'saving' | 'saved'

/** Rough width of the title field: wide characters such as Chinese take two columns. */
export function titleColumns(title: string): number {
  let columns = 0
  for (const char of title) columns += (char.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1
  return Math.max(columns, 4) + 1
}

export function DocPage({ docId }: { docId: string }) {
  // A different document gets a fresh page: no state from the previous one may leak into it.
  return <DocView key={docId} docId={docId} />
}

function DocView({ docId }: { docId: string }) {
  const { t } = useTranslation(['product'])
  const api = useApiClient()
  const client = useQueryClient()
  const organizationId = useWorkspaceId()
  const me = useProductUser()
  const endpoint = useCollabEndpoint()
  const scope = useMemo(() => ({ organizationId, id: docId }), [organizationId, docId])
  const memory = useMemo(() => readDocMemory(window.localStorage, me.id, docId), [me.id, docId])

  const meta = useQuery({
    ...docQueries.doc(api, scope),
    retry: (count, error) => !denialOf(error) && count < 2,
    refetchInterval: DOC_META_REFETCH_MS
  })
  const { session, state } = useCollabSession({
    endpoint,
    documentName: collabDocumentName(organizationId, docId),
    fetchToken: () => docRequests.collabToken(api, scope),
    persist: browserPersistence(me.id)
  })
  const [editor, setEditor] = useState<Editor | null>(null)
  const [sharing, setSharing] = useState(false)
  const [history, setHistory] = useState(false)
  /** Who last put an earlier version back while this page was open; the text changed under everyone. */
  const [restoredBy, setRestoredBy] = useState<{ userId: string | null } | null>(null)
  const stats = useDocStats(editor)
  const people = usePresence(session)

  const doc = meta.data
  const role = state?.role ?? doc?.role ?? memory?.role ?? null
  const title = doc?.title ?? memory?.title ?? ''
  const metaDenied = meta.isError ? denialOf(meta.error) : null

  // Remember enough to reopen the document without a connection; forget it when access is gone.
  useEffect(() => {
    if (doc) writeDocMemory(window.localStorage, me.id, docId, { title: doc.title, role: state?.role ?? doc.role })
  }, [doc, state?.role, me.id, docId])
  const lost = state?.denied === 'forbidden' || state?.denied === 'not_found' || metaDenied !== null
  useEffect(() => {
    if (lost) forgetDocMemory(window.localStorage, me.id, docId)
  }, [lost, me.id, docId])

  // Once the text is on screen it stays there through reconnects.
  const [opened, setOpened] = useState(false)
  const offline = state?.connection === 'offline'
  const readable = Boolean(state?.synced) || Boolean(state?.localReady && offline && memory)
  useEffect(() => {
    if (readable) setOpened(true)
  }, [readable])

  const problem: DocProblem | null =
    state?.denied ??
    metaDenied ??
    (doc?.deletedAt ? 'trashed' : null) ??
    (offline && !opened && state.localReady && !memory ? 'unavailable' : null)
  const editable = !problem && role !== null && role !== 'viewer'
  const status: DocStatus = offline
    ? 'offline'
    : !state?.synced
      ? 'connecting'
      : state.pendingChanges
        ? 'saving'
        : 'saved'

  const rename = useMutation(
    contentMutations.updateAsset.options(
      api,
      { organizationId },
      {
        onSuccess: asset => {
          client.setQueryData<Doc>(docKeys.doc(organizationId, docId), current =>
            current ? { ...current, title: asset.title } : current
          )
          void client.invalidateQueries({ queryKey: contentKeys.assets(organizationId) })
        }
      }
    )
  )

  // Comments: the conversations come from the API, the marks that tie them to text from the editor.
  const comments = useQuery({
    ...docQueries.comments(api, scope),
    enabled: !problem,
    retry: (count, error) => !denialOf(error) && count < 2,
    refetchInterval: DOC_COMMENTS_REFETCH_MS
  })
  useEffect(() => {
    if (!session) return
    return session.onCommentsChange(() => {
      void client.invalidateQueries({ queryKey: docKeys.comments(organizationId, docId) })
    })
  }, [session, client, organizationId, docId])
  const threads = useMemo(() => comments.data?.items ?? [], [comments.data])
  const anchored = useAnchoredThreads(editor)
  const [commenting, setCommenting] = useState(false)
  const [activeThread, setActiveThread] = useState<string | null>(null)
  const [draft, setDraft] = useState<CommentDraft | null>(null)
  // The drafted range follows the text while the comment is being written.
  const draftRange = useRef<CommentRange | null>(null)
  useEffect(() => {
    draftRange.current = draft ? { from: draft.from, to: draft.to } : null
    if (!editor || !draft) return
    const follow = ({
      transaction
    }: {
      transaction: { docChanged: boolean; mapping: { map(pos: number, assoc?: number): number } }
    }) => {
      const range = draftRange.current
      if (!range || !transaction.docChanged) return
      draftRange.current = { from: transaction.mapping.map(range.from), to: transaction.mapping.map(range.to, -1) }
    }
    editor.on('transaction', follow)
    return () => {
      editor.off('transaction', follow)
    }
  }, [editor, draft])
  const startComment = useCallback(() => {
    const range = editor ? selectedCommentRange(editor) : null
    if (!range) return
    setDraft(range)
    setCommenting(true)
  }, [editor])
  const openThreads = threads.filter(thread => thread.status === 'open')
  const highlight = commentHighlightCss(
    openThreads.map(thread => thread.id),
    activeThread
  )
  const showThread = (threadId: string | null) => {
    setActiveThread(threadId)
    if (threadId) scrollToThread(document, threadId)
  }

  useEffect(() => {
    if (!session) return
    return session.onVersionChange(change => {
      if (change.change === 'restored') setRestoredBy({ userId: change.userId })
    })
  }, [session])
  const restorer = restoredBy?.userId
    ? (people.find(person => person.id === restoredBy.userId)?.name ??
      doc?.members.find(member => member.userId === restoredBy.userId)?.name)
    : undefined

  const user: CollabToken['user'] = state?.user ?? {
    id: me.id,
    name: me.name || me.email,
    image: me.image ?? null,
    color: collabColor(me.id)
  }
  const labels = useMemo(
    () => ({
      placeholder: t('product:doc.editor.placeholder'),
      bold: t('product:doc.editor.bold'),
      italic: t('product:doc.editor.italic'),
      heading: t('product:doc.editor.heading'),
      bulletList: t('product:doc.editor.bulletList'),
      taskList: t('product:doc.editor.taskList'),
      quote: t('product:doc.editor.quote'),
      code: t('product:doc.editor.code'),
      link: t('product:doc.editor.link'),
      linkPrompt: t('product:doc.editor.linkPrompt'),
      comment: t('product:doc.editor.comment')
    }),
    [t]
  )

  return (
    <ProductPage
      title={title || t('product:studio.untitled')}
      heading={
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button asChild variant="ghost" size="icon-sm" className="rounded-full">
            <GoLink href={pathsConfig.app.studio} aria-label={t('product:doc.back')}>
              <Icons.ArrowLeft className="size-4.5" />
            </GoLink>
          </Button>
          <GoLink href={pathsConfig.app.studio} className="text-muted-foreground text-sm max-md:hidden">
            {t('product:nav.studio')}
          </GoLink>
          <Icons.ChevronRight className="text-muted-foreground size-4 shrink-0 max-md:hidden" />
          <DocTitle
            title={title}
            editable={editable && !offline}
            failed={rename.isError}
            onRename={next => rename.mutate({ id: docId, title: next })}
          />
          {problem ? null : <StatusLine status={status} editing={people.length} viewOnly={role === 'viewer'} />}
        </div>
      }
      actions={
        problem ? null : (
          <>
            <Presence people={people} />
            <Button
              variant="ghost"
              size="sm"
              className="rounded-full"
              aria-label={t('product:doc.comments.button')}
              aria-pressed={commenting}
              title={t('product:doc.comments.button')}
              data-testid="doc-comments-button"
              onClick={() => setCommenting(open => !open)}
            >
              <Icons.MessageCircle className="size-4.5" />
              {openThreads.length > 0 ? <span className="text-xs tabular-nums">{openThreads.length}</span> : null}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="rounded-full"
              aria-label={t('product:doc.history.button')}
              title={t('product:doc.history.button')}
              data-testid="doc-history-button"
              onClick={() => setHistory(true)}
            >
              <Icons.ClockFading className="size-4.5" />
            </Button>
            {doc ? (
              <Button variant="outline" size="sm" className="rounded-full" onClick={() => setSharing(true)}>
                {t('product:doc.share.button')}
              </Button>
            ) : null}
          </>
        )
      }
    >
      {problem ? (
        <ProblemView problem={problem} />
      ) : (
        <div className="relative flex h-full min-h-0 gap-3">
          {highlight ? <style data-testid="doc-comment-styles">{highlight}</style> : null}
          <Outline stats={stats} editor={editor} />
          <section
            className="glass min-w-0 flex-1 overflow-y-auto rounded-[20px] px-6 py-10 max-md:px-4 max-md:py-6"
            data-testid="doc-surface"
            data-ready={opened}
            onClick={event => {
              // Picking marked text shows its conversation.
              const threadId = threadAtTarget(event.target)
              if (!threadId || !openThreads.some(thread => thread.id === threadId)) return
              setCommenting(true)
              setActiveThread(threadId)
            }}
          >
            {restoredBy ? (
              <p
                role="status"
                data-testid="doc-restored"
                className="glass-thin text-foreground mx-auto mb-6 flex max-w-2xl items-center gap-2 rounded-[14px] px-3 py-2 text-sm"
              >
                <Icons.Undo2 className="text-primary size-4 shrink-0" />
                <span className="min-w-0 flex-1 text-pretty">
                  {restoredBy.userId === me.id
                    ? t('product:doc.history.restoredByYou')
                    : restorer
                      ? t('product:doc.history.restoredBy', { name: restorer })
                      : t('product:doc.history.restoredBySomeone')}
                </span>
                <Button variant="ghost" size="sm" onClick={() => setRestoredBy(null)}>
                  {t('product:doc.history.dismiss')}
                </Button>
              </p>
            ) : null}
            {session && opened ? (
              <DocEditor
                session={session}
                user={user}
                editable={editable}
                labels={labels}
                onEditor={setEditor}
                onComment={offline ? undefined : startComment}
              />
            ) : (
              <p className="text-muted-foreground flex h-full items-center justify-center gap-2 text-sm" role="status">
                <Icons.Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
                {t('product:doc.loading')}
              </p>
            )}
          </section>
          {commenting ? (
            <CommentsPanel
              docId={docId}
              session={session}
              threads={threads}
              anchored={anchored}
              loading={comments.isPending}
              failed={comments.isError}
              draft={draft}
              activeThreadId={activeThread}
              onActivate={showThread}
              onStarted={threadId => {
                if (editor && draftRange.current) anchorThread(editor, draftRange.current, threadId)
                setDraft(null)
              }}
              onDraftDiscarded={() => setDraft(null)}
              onRemoved={threadId => {
                if (editor && editable) unanchorThread(editor, threadId)
              }}
              onClose={() => {
                setCommenting(false)
                setDraft(null)
              }}
            />
          ) : null}
        </div>
      )}
      {doc ? <ShareDialog doc={doc} open={sharing} onOpenChange={setSharing} /> : null}
      {problem ? null : (
        <VersionHistory
          docId={docId}
          session={session}
          canEdit={editable}
          online={status === 'saved' || status === 'saving'}
          open={history}
          onOpenChange={setHistory}
        />
      )}
    </ProductPage>
  )
}

function DocTitle({
  title,
  editable,
  failed,
  onRename
}: {
  title: string
  editable: boolean
  failed: boolean
  onRename(title: string): void
}) {
  const { t } = useTranslation(['product'])
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? title
  const commit = () => {
    const next = (draft ?? '').trim()
    setDraft(null)
    if (next && next !== title) onRename(next)
  }
  return (
    <h1 className="flex min-w-0 items-center gap-2">
      <input
        value={shown}
        readOnly={!editable}
        maxLength={ASSET_TITLE_MAX_LENGTH}
        aria-label={t('product:doc.titleLabel')}
        aria-invalid={failed || undefined}
        placeholder={t('product:studio.untitled')}
        data-testid="doc-title"
        style={{ width: `${titleColumns(shown)}ch` }}
        className={cn(
          'text-foreground max-w-[40vw] min-w-0 truncate rounded-md bg-transparent px-1 text-lg font-semibold outline-none',
          editable && 'hover:bg-glass-strong focus-visible:ring-ring focus-visible:ring-2'
        )}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            setDraft(null)
            // Leave the field after the draft is dropped, so blur has nothing to commit.
            const field = event.currentTarget
            queueMicrotask(() => field.blur())
          }
        }}
      />
      {failed ? (
        <span className="text-destructive text-xs" role="alert">
          {t('product:doc.renameFailed')}
        </span>
      ) : null}
    </h1>
  )
}

function StatusLine({ status, editing, viewOnly }: { status: DocStatus; editing: number; viewOnly: boolean }) {
  const { t } = useTranslation(['product'])
  return (
    <span
      role="status"
      data-testid="doc-status"
      data-status={status}
      className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-xs max-md:hidden"
    >
      {status === 'offline' ? (
        <Icons.WifiOff className="size-3.5" />
      ) : (
        <span
          aria-hidden
          className={cn('size-1.5 rounded-full', status === 'saved' ? 'bg-primary' : 'bg-muted-foreground')}
        />
      )}
      <span>
        {t(`product:doc.status.${status}`)}
        {status !== 'offline' && editing > 1 ? ` · ${t('product:doc.editing', { count: editing })}` : ''}
        {viewOnly ? ` · ${t('product:doc.status.viewOnly')}` : ''}
      </span>
    </span>
  )
}

function Presence({ people }: { people: DocPerson[] }) {
  const { t } = useTranslation(['product'])
  if (people.length === 0) return null
  const shown = people.slice(0, DOC_PRESENCE_LIMIT)
  return (
    <ul className="flex items-center -space-x-2" aria-label={t('product:doc.people')} data-testid="doc-presence">
      {shown.map(person => (
        <li key={person.id} title={person.name} data-user={person.id}>
          <Avatar className="ring-background size-8 ring-2" style={{ outline: `2px solid ${person.color}` }}>
            {person.image ? <AvatarImage src={person.image} alt="" /> : null}
            <AvatarFallback>{person.name.trim().charAt(0).toUpperCase() || '?'}</AvatarFallback>
          </Avatar>
          <span className="sr-only">{person.name}</span>
        </li>
      ))}
      {people.length > shown.length ? (
        <li className="bg-muted ring-background flex size-8 items-center justify-center rounded-full text-xs font-medium ring-2">
          +{people.length - shown.length}
        </li>
      ) : null}
    </ul>
  )
}

function Outline({ stats, editor }: { stats: DocStats; editor: Editor | null }) {
  const { t } = useTranslation(['product'])
  const go = (pos: number) => {
    const node = editor?.view.nodeDOM(pos)
    if (node instanceof HTMLElement) node.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return (
    <aside
      className="glass flex w-56 shrink-0 flex-col gap-3 rounded-[20px] p-4 max-lg:hidden"
      data-testid="doc-outline"
    >
      <h2 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
        {t('product:doc.outline')}
      </h2>
      {stats.headings.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('product:doc.outlineEmpty')}</p>
      ) : (
        <ol className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {stats.headings.map(heading => (
            <li key={heading.pos}>
              <button
                type="button"
                onClick={() => go(heading.pos)}
                style={{ paddingLeft: `${(Math.min(heading.level, 4) - 1) * 12 + 10}px` }}
                className="text-muted-foreground hover:text-foreground hover:bg-glass-strong focus-visible:ring-ring w-full truncate rounded-[10px] py-1.5 pr-2 text-left text-sm outline-none focus-visible:ring-2"
              >
                {heading.text}
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="flex-1" />
      <p className="text-muted-foreground text-xs tabular-nums" data-testid="doc-word-count">
        {t('product:doc.words', { count: stats.words })} ·{' '}
        {t('product:doc.readTime', { count: Math.max(1, Math.ceil(stats.words / WORDS_PER_MINUTE)) })}
      </p>
    </aside>
  )
}

function ProblemView({ problem }: { problem: DocProblem }) {
  const { t } = useTranslation(['product'])
  return (
    <section
      className="glass flex h-full min-h-80 flex-col items-center justify-center gap-4 rounded-[20px] p-8 text-center"
      role="alert"
      data-testid="doc-problem"
      data-problem={problem}
    >
      <span className="glass-thin text-primary flex size-14 items-center justify-center rounded-[20px]">
        {problem === 'unavailable' ? <Icons.WifiOff className="size-6" /> : <Icons.Lock className="size-6" />}
      </span>
      <h2 className="text-foreground text-xl font-semibold text-balance">{t(`product:doc.denied.${problem}.title`)}</h2>
      <p className="text-muted-foreground max-w-md text-sm text-pretty">
        {t(`product:doc.denied.${problem}.description`)}
      </p>
      <Button asChild variant="outline">
        <GoLink href={pathsConfig.app.studio}>{t('product:doc.back')}</GoLink>
      </Button>
    </section>
  )
}
