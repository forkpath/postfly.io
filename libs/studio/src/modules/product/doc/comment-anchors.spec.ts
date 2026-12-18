import { Editor } from '@tiptap/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { commentThreadIds, createDocExtensions } from '@libs/doc-schema'

import {
  anchoredThreadIds,
  anchorThread,
  commentHighlightCss,
  scrollToThread,
  selectedCommentRange,
  threadAtTarget,
  unanchorThread
} from './comment-anchors'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

let editor: Editor
function editorWith(content: string): Editor {
  editor = new Editor({ extensions: createDocExtensions(), content })
  return editor
}
afterEach(() => {
  editor?.destroy()
  document.body.innerHTML = ''
})

describe('@m1.2 P-2.4 comment anchors', () => {
  it('reads the selected text as the range and quote of a new comment', () => {
    editorWith('<p>Be at the pagoda by seven.</p><p>Then walk.</p>')
    expect(selectedCommentRange(editor)).toBeNull()
    editor.commands.setTextSelection({ from: 7, to: 17 })
    expect(selectedCommentRange(editor)).toEqual({ from: 7, to: 17, quote: 'the pagoda' })
    // 跨段落的选择：引用里段落之间留一个空格。
    editor.commands.setTextSelection({ from: 21, to: 33 })
    expect(selectedCommentRange(editor)?.quote).toBe('seven. Then')
    // 只选中了空白：没有可评论的文字。
    editorWith('<p>a&nbsp;&nbsp;&nbsp;b</p>')
    editor.commands.setTextSelection({ from: 2, to: 4 })
    expect(selectedCommentRange(editor)).toBeNull()
  })

  it('keeps the quote to the length the server accepts', () => {
    editorWith(`<p>${'word '.repeat(100)}</p>`)
    editor.commands.selectAll()
    expect(selectedCommentRange(editor)?.quote).toHaveLength(280)
  })

  it('M1.2-A10 marks text with a thread, lets threads overlap, and takes a mark off again', () => {
    editorWith('<p>Be at the pagoda by seven.</p>')
    expect(anchorThread(editor, { from: 7, to: 17 }, A)).toBe(true)
    expect(anchorThread(editor, { from: 11, to: 26 }, B)).toBe(true)
    expect(anchoredThreadIds(editor)).toEqual(new Set([A, B]))
    expect(commentThreadIds(editor.getJSON()).sort()).toEqual([A, B])
    expect(editor.getHTML()).toContain(`data-comment-thread="${A}"`)

    unanchorThread(editor, A)
    expect(anchoredThreadIds(editor)).toEqual(new Set([B]))
    // 再去掉一次、去掉一个不存在的线程：文档不变。
    const dispatch = vi.spyOn(editor.view, 'dispatch')
    unanchorThread(editor, A)
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('M1.2-A10 has nothing to mark once the text is gone', () => {
    editorWith('<p>Short</p>')
    expect(anchorThread(editor, { from: 4, to: 4 }, A)).toBe(false)
    expect(anchorThread(editor, { from: 40, to: 60 }, A)).toBe(false)
    expect(anchoredThreadIds(editor).size).toBe(0)
    // 文字删掉以后，线程不再有标记。
    anchorThread(editor, { from: 1, to: 6 }, A)
    editor.commands.setContent('<p>Rewritten</p>')
    expect(anchoredThreadIds(editor).size).toBe(0)
  })

  it('highlights the text of open threads only, the active one more', () => {
    expect(commentHighlightCss([], A)).toBe('')
    const css = commentHighlightCss([A, B], B)
    expect(css).toContain(`[data-comment-thread="${A}"],[data-comment-thread="${B}"]{`)
    expect(css.match(/\{/g)).toHaveLength(2)
    expect(commentHighlightCss([A], B).match(/\{/g)).toHaveLength(1)
    // 不是 id 的字符串不会进选择器。
    expect(commentHighlightCss(['"]{} body{display:none}'], null)).toBe('')
    expect(commentHighlightCss([A, 'x"]'], null)).not.toContain('x"')
  })

  it("finds the thread a click landed on and scrolls to a thread's text", () => {
    document.body.innerHTML = `<p><span data-comment-thread="${A}">outer <b><span data-comment-thread="${B}">inner</span></b></span> plain</p>`
    const inner = document.querySelector(`[data-comment-thread="${B}"]`) as HTMLElement
    expect(threadAtTarget(inner)).toBe(B)
    expect(threadAtTarget(document.querySelector('b'))).toBe(A)
    expect(threadAtTarget(document.querySelector('p'))).toBeNull()
    expect(threadAtTarget(null)).toBeNull()

    inner.scrollIntoView = vi.fn()
    scrollToThread(document, B)
    expect(inner.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
    scrollToThread(document, 'not-an-id"]')
    scrollToThread(document, '33333333-3333-4333-8333-333333333333')
    expect(inner.scrollIntoView).toHaveBeenCalledTimes(1)
  })
})
