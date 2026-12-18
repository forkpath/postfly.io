import type { JSONContent } from '@tiptap/core'

import { prosemirrorJSONToYDoc, prosemirrorJSONToYXmlFragment, yDocToProsemirrorJSON } from '@tiptap/y-tiptap'
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'

import { createDocSchema } from './extensions'

export type DocJson = JSONContent

/** The Yjs XML fragment that holds the text. It is the name Tiptap's collaboration extension uses by default. */
export const DOC_FRAGMENT = 'default'

/** What a new document contains: one empty paragraph. */
export const EMPTY_DOC_JSON: DocJson = { type: 'doc', content: [{ type: 'paragraph' }] }

let cachedSchema: ReturnType<typeof createDocSchema> | null = null
function schema() {
  cachedSchema ??= createDocSchema()
  return cachedSchema
}

/**
 * Checks a document against the schema and returns it in normal form. Throws when it holds a node, a
 * mark or a nesting the schema does not allow, so nothing unknown reaches storage.
 */
export function normalizeDocJson(json: DocJson): DocJson {
  const node = schema().nodeFromJSON(json)
  node.check()
  return node.toJSON() as DocJson
}

/** Encodes a document as the Yjs update that is stored and synced. */
export function docJsonToState(json: DocJson): Uint8Array {
  const doc = prosemirrorJSONToYDoc(schema(), normalizeDocJson(json), DOC_FRAGMENT)
  try {
    return encodeStateAsUpdate(doc)
  } finally {
    doc.destroy()
  }
}

/** Reads the document out of a stored Yjs state. An empty state gives an empty document. */
export function docStateToJson(state: Uint8Array): DocJson {
  const doc = new Doc()
  try {
    if (state.byteLength > 0) applyUpdate(doc, state)
    return yDocToDocJson(doc)
  } finally {
    doc.destroy()
  }
}

/**
 * Makes a live document read like an earlier saved state. The live document keeps its history: the
 * difference is applied as ordinary edits, so everyone connected sees the text change and nobody
 * has to reload. `origin` marks the transaction for whoever observes the document.
 */
export function restoreDocState(target: Doc, saved: Uint8Array, origin?: unknown): void {
  const json = normalizeDocJson(docStateToJson(saved))
  target.transact(() => {
    prosemirrorJSONToYXmlFragment(schema(), json, target.getXmlFragment(DOC_FRAGMENT))
  }, origin)
}

/** Reads the document out of a live Yjs document. */
export function yDocToDocJson(doc: Doc): DocJson {
  const json = yDocToProsemirrorJSON(doc, DOC_FRAGMENT) as DocJson
  return json.content && json.content.length > 0 ? json : EMPTY_DOC_JSON
}

const BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'codeBlock',
  'listItem',
  'taskItem',
  'tableCell',
  'tableHeader',
  'blockquote',
  'horizontalRule',
  'assetEmbed'
])

/**
 * The text of a document with one line per block, for search indexing and word counts. Embedded assets
 * contribute their title.
 */
export function docJsonToText(json: DocJson): string {
  const lines: string[] = []
  let line = ''
  const flush = () => {
    if (line.trim().length > 0) lines.push(line.trim())
    line = ''
  }
  const walk = (node: JSONContent) => {
    if (node.type === 'text') {
      line += node.text ?? ''
      return
    }
    if (node.type === 'hardBreak') {
      line += '\n'
      return
    }
    const block = node.type !== undefined && BLOCK_TYPES.has(node.type)
    if (block) flush()
    if (node.type === 'assetEmbed' && typeof node.attrs?.['title'] === 'string') line += node.attrs['title']
    for (const child of node.content ?? []) walk(child)
    if (block) flush()
  }
  walk(json)
  flush()
  return lines.join('\n')
}

const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/g

/** Word count as writers expect it: every CJK character counts as one, other scripts count by word. */
export function countWords(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0
  const rest = text.replace(CJK, ' ').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0
  return cjk + rest
}

/** Ids of the comment threads that still have text anchored in the document. */
export function commentThreadIds(json: DocJson): string[] {
  const ids = new Set<string>()
  const walk = (node: JSONContent) => {
    for (const mark of node.marks ?? []) {
      const id: unknown = mark.attrs?.['threadId']
      if (mark.type === 'comment' && typeof id === 'string') ids.add(id)
    }
    for (const child of node.content ?? []) walk(child)
  }
  walk(json)
  return [...ids]
}
