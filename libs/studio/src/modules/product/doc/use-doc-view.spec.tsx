import type { CollabSession } from './collab-session'

import { act, cleanup, renderHook } from '@testing-library/react'
import { Editor } from '@tiptap/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createDocExtensions } from '@libs/doc-schema'

import { anchorThread } from './comment-anchors'
import { DOC_STATS_DELAY_MS, readDocStats, useAnchoredThreads, useDocStats, usePresence } from './use-doc-view'

function editorWith(content: string): Editor {
  return new Editor({ extensions: createDocExtensions(), content })
}

function fakeSession(states: Map<number, unknown>) {
  const listeners = new Set<() => void>()
  const awareness = {
    getStates: () => states,
    on: (_: string, listener: () => void) => void listeners.add(listener),
    off: (_: string, listener: () => void) => void listeners.delete(listener)
  }
  return {
    session: { provider: { awareness } } as unknown as CollabSession,
    listeners,
    change: () => listeners.forEach(listener => listener())
  }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('@m1.2 P-2.4 outline and word count', () => {
  it('lists the headings in order with their level and skips empty ones', () => {
    const editor = editorWith('<h1>Kyoto in 3 days</h1><p>Be early.</p><h2></h2><h2>Day 1</h2><p>Walk.</p>')
    const stats = readDocStats(editor)
    expect(stats.headings.map(({ level, text }) => ({ level, text }))).toEqual([
      { level: 1, text: 'Kyoto in 3 days' },
      { level: 2, text: 'Day 1' }
    ])
    expect(stats.headings[0]?.pos).toBe(0)
    expect(stats.words).toBe(9)
    editor.destroy()
  })

  it('follows edits after a short pause instead of on every keystroke', () => {
    vi.useFakeTimers()
    const editor = editorWith('<p>One two</p>')
    const { result, unmount } = renderHook(() => useDocStats(editor))
    expect(result.current.words).toBe(2)

    act(() => {
      editor.commands.setContent('<h2>Plan</h2><p>One two three</p>')
    })
    expect(result.current.words).toBe(2)
    act(() => {
      vi.advanceTimersByTime(DOC_STATS_DELAY_MS)
    })
    expect(result.current.words).toBe(4)
    expect(result.current.headings.map(heading => heading.text)).toEqual(['Plan'])

    unmount()
    editor.destroy()
  })

  it('has nothing to show before the editor exists', () => {
    const { result } = renderHook(() => useDocStats(null))
    expect(result.current).toEqual({ headings: [], words: 0 })
  })
})

describe('@m1.2 P-2.4 M1.2-A1 who is in the document', () => {
  it('shows each person once, however many tabs they have open, and follows changes', () => {
    const states = new Map<number, unknown>([
      [1, { user: { id: 'u1', name: 'Mina', color: '#5B7F3A', image: null } }],
      [2, { user: { id: 'u1', name: 'Mina', color: '#5B7F3A', image: null } }],
      [3, { user: { id: 'u2', name: 'Leo', image: 'https://cdn.example.test/leo.png' } }],
      [4, {}],
      [5, { user: { name: 'no id' } }]
    ])
    const fake = fakeSession(states)
    const { result, unmount } = renderHook(() => usePresence(fake.session))
    expect(result.current).toEqual([
      { id: 'u1', name: 'Mina', color: '#5B7F3A', image: null },
      { id: 'u2', name: 'Leo', color: '#888888', image: 'https://cdn.example.test/leo.png' }
    ])

    states.delete(3)
    act(() => fake.change())
    expect(result.current.map(person => person.id)).toEqual(['u1'])

    unmount()
    expect(fake.listeners.size).toBe(0)
  })

  it('is empty without a session', () => {
    const { result } = renderHook(() => usePresence(null))
    expect(result.current).toEqual([])
  })
})

describe('@m1.2 P-2.4 M1.2-A10 anchored comment threads', () => {
  const THREAD = '11111111-1111-4111-8111-111111111111'

  it('follows marks as they are added and as their text is deleted', () => {
    vi.useFakeTimers()
    const editor = editorWith('<p>Be at the pagoda by seven.</p>')
    const { result, rerender, unmount } = renderHook(({ current }) => useAnchoredThreads(current), {
      initialProps: { current: null as Editor | null }
    })
    // 正文还没显示：不知道。
    expect(result.current).toBeNull()
    rerender({ current: editor })
    expect(result.current).toEqual(new Set())

    act(() => {
      anchorThread(editor, { from: 7, to: 17 }, THREAD)
      vi.advanceTimersByTime(DOC_STATS_DELAY_MS)
    })
    expect(result.current).toEqual(new Set([THREAD]))
    // 别处的编辑不换集合对象，免得整页重画。
    const before = result.current
    act(() => {
      editor.commands.insertContentAt(1, 'Please ')
      vi.advanceTimersByTime(DOC_STATS_DELAY_MS)
    })
    expect(result.current).toBe(before)

    act(() => {
      editor.commands.setContent('<p>Rewritten</p>')
      vi.advanceTimersByTime(DOC_STATS_DELAY_MS)
    })
    expect(result.current).toEqual(new Set())
    unmount()
    editor.destroy()
  })
})
