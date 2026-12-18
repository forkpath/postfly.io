'use client'

import type { CollabSession } from './collab-session'
import type { Editor } from '@tiptap/react'

import { useEffect, useState } from 'react'

import { countWords, docJsonToText } from '@libs/doc-schema'

import { anchoredThreadIds } from './comment-anchors'

export interface DocHeading {
  /** Position of the heading in the document, used to scroll to it. */
  pos: number
  level: number
  text: string
}

export interface DocStats {
  headings: DocHeading[]
  words: number
}

/** How long typing has to pause before the outline and word count are worked out again. */
export const DOC_STATS_DELAY_MS = 250
/** Reading speed used for the "min read" estimate. */
export const WORDS_PER_MINUTE = 250

export function readDocStats(editor: Editor): DocStats {
  const headings: DocHeading[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'heading') return true
    const text = node.textContent.trim()
    if (text) headings.push({ pos, level: Number(node.attrs['level']) || 1, text })
    return false
  })
  return { headings, words: countWords(docJsonToText(editor.getJSON())) }
}

/** The outline and word count of the open document, following local and remote edits. */
export function useDocStats(editor: Editor | null): DocStats {
  const [stats, setStats] = useState<DocStats>({ headings: [], words: 0 })
  useEffect(() => {
    if (!editor) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const compute = () => setStats(readDocStats(editor))
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(compute, DOC_STATS_DELAY_MS)
    }
    compute()
    editor.on('update', schedule)
    return () => {
      editor.off('update', schedule)
      clearTimeout(timer)
    }
  }, [editor])
  return stats
}

/**
 * The comment threads that have marked text in the open document, following local and remote
 * edits. Null until the text is on screen, when only the server knows.
 */
export function useAnchoredThreads(editor: Editor | null): Set<string> | null {
  const [anchored, setAnchored] = useState<Set<string> | null>(null)
  useEffect(() => {
    if (!editor) {
      setAnchored(null)
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const compute = () => {
      const next = anchoredThreadIds(editor)
      setAnchored(current =>
        current && current.size === next.size && [...next].every(id => current.has(id)) ? current : next
      )
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(compute, DOC_STATS_DELAY_MS)
    }
    compute()
    editor.on('update', schedule)
    return () => {
      editor.off('update', schedule)
      clearTimeout(timer)
    }
  }, [editor])
  return anchored
}

export interface DocPerson {
  id: string
  name: string
  color: string
  image: string | null
}

function personOf(value: unknown): DocPerson | null {
  const user = value as Partial<Record<keyof DocPerson, unknown>> | null | undefined
  if (!user || typeof user.id !== 'string') return null
  return {
    id: user.id,
    name: typeof user.name === 'string' ? user.name : '',
    color: typeof user.color === 'string' ? user.color : '#888888',
    image: typeof user.image === 'string' ? user.image : null
  }
}

/** Everyone who has the document open right now, one entry per person however many tabs they use. */
export function usePresence(session: CollabSession | null): DocPerson[] {
  const [people, setPeople] = useState<DocPerson[]>([])
  useEffect(() => {
    const awareness = session?.provider.awareness
    if (!awareness) {
      setPeople([])
      return
    }
    const read = () => {
      const seen = new Map<string, DocPerson>()
      awareness.getStates().forEach(state => {
        const person = personOf((state as { user?: unknown }).user)
        if (person && !seen.has(person.id)) seen.set(person.id, person)
      })
      setPeople([...seen.values()])
    }
    read()
    awareness.on('change', read)
    return () => awareness.off('change', read)
  }, [session])
  return people
}
