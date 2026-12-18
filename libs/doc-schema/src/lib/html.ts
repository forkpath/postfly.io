import type { DocJson } from './convert'

import { generateHTML, generateJSON } from '@tiptap/html/server'

import { normalizeDocJson } from './convert'
import { createDocExtensions } from './extensions'

/**
 * Reads HTML into a document. Only what the schema knows survives: scripts, styles, frames and
 * unknown attributes are dropped on the way in, so imported or clipped pages cannot carry code.
 */
export function htmlToDocJson(html: string): DocJson {
  return normalizeDocJson(generateJSON(html, createDocExtensions()) as DocJson)
}

/** Writes a document as HTML, with embedded assets and comment anchors as data attributes. */
export function docJsonToHtml(json: DocJson): string {
  return generateHTML(normalizeDocJson(json), createDocExtensions())
}
