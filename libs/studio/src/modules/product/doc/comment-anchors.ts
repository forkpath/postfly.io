import type { Editor } from '@tiptap/react'

import { DOC_COMMENT_QUOTE_MAX_LENGTH } from '@libs/asset-contract'

/** A stretch of text picked for a new comment. Positions move with the text while the comment is written. */
export interface CommentRange {
  from: number
  to: number
}

const THREAD_ID = /^[0-9a-f-]{36}$/i

/** The selected text as a range and the start of what it says; null when nothing is selected. */
export function selectedCommentRange(editor: Editor): (CommentRange & { quote: string }) | null {
  const { from, to, empty } = editor.state.selection
  if (empty) return null
  const quote = editor.state.doc.textBetween(from, to, ' ').trim().slice(0, DOC_COMMENT_QUOTE_MAX_LENGTH)
  return quote ? { from, to, quote } : null
}

/** Ids of the threads that have marked text in the document right now. */
export function anchoredThreadIds(editor: Editor): Set<string> {
  const ids = new Set<string>()
  editor.state.doc.descendants(node => {
    for (const mark of node.marks) {
      const id: unknown = mark.attrs['threadId']
      if (mark.type.name === 'comment' && typeof id === 'string') ids.add(id)
    }
    return true
  })
  return ids
}

/** Marks the range with the thread's id. False when the text is gone, so there is nothing left to mark. */
export function anchorThread(editor: Editor, range: CommentRange, threadId: string): boolean {
  const size = editor.state.doc.content.size
  const from = Math.max(0, Math.min(range.from, size))
  const to = Math.max(0, Math.min(range.to, size))
  if (to <= from) return false
  const mark = editor.schema.marks['comment']
  if (!mark) return false
  editor.view.dispatch(editor.state.tr.addMark(from, to, mark.create({ threadId })))
  return true
}

/** Takes the thread's mark off the text, wherever it is. */
export function unanchorThread(editor: Editor, threadId: string): void {
  const transaction = editor.state.tr
  editor.state.doc.descendants((node, position) => {
    for (const mark of node.marks) {
      if (mark.type.name === 'comment' && mark.attrs['threadId'] === threadId) {
        transaction.removeMark(position, position + node.nodeSize, mark)
      }
    }
    return true
  })
  if (transaction.docChanged) editor.view.dispatch(transaction)
}

/**
 * Styles for the marked text of open threads; resolved and unknown threads get none, so their
 * text reads as plain text. Ids come from the server and are checked before they go into a selector.
 */
export function commentHighlightCss(openThreadIds: string[], activeThreadId: string | null): string {
  const selector = (id: string) => `[data-comment-thread="${id}"]`
  const open = openThreadIds.filter(id => THREAD_ID.test(id))
  if (open.length === 0) return ''
  const base = `${open.map(selector).join(',')}{background-color:color-mix(in oklab,var(--primary) 16%,transparent);border-bottom:2px solid color-mix(in oklab,var(--primary) 55%,transparent);cursor:pointer}`
  const active =
    activeThreadId && open.includes(activeThreadId)
      ? `${selector(activeThreadId)}{background-color:color-mix(in oklab,var(--primary) 34%,transparent)}`
      : ''
  return base + active
}

/** The innermost thread a click landed on, if it landed on marked text. */
export function threadAtTarget(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null
  return target.closest('[data-comment-thread]')?.getAttribute('data-comment-thread') ?? null
}

export function scrollToThread(root: ParentNode, threadId: string): void {
  if (!THREAD_ID.test(threadId)) return
  root.querySelector(`[data-comment-thread="${threadId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
