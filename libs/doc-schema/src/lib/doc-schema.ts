/**
 * The single list of rich-text node and mark types. The web editor, the mobile WebView and the
 * server-side converters must all build their Tiptap extensions from this list; if they differ,
 * converting between Yjs and JSON silently drops nodes.
 *
 * M0 only fixes the version and the names. The Tiptap extensions themselves arrive in M1.2.
 */
export const DOC_SCHEMA_VERSION = 1 as const

export const DOC_NODE_TYPES = [
  'doc',
  'paragraph',
  'text',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'taskList',
  'taskItem',
  'blockquote',
  'codeBlock',
  'horizontalRule',
  'hardBreak',
  'table',
  'tableRow',
  'tableHeader',
  'tableCell',
  'assetEmbed'
] as const
export type DocNodeType = (typeof DOC_NODE_TYPES)[number]

export const DOC_MARK_TYPES = ['bold', 'italic', 'strike', 'code', 'link', 'comment', 'aiSuggestion'] as const
export type DocMarkType = (typeof DOC_MARK_TYPES)[number]

export function isDocNodeType(value: string): value is DocNodeType {
  return (DOC_NODE_TYPES as readonly string[]).includes(value)
}

export function isDocMarkType(value: string): value is DocMarkType {
  return (DOC_MARK_TYPES as readonly string[]).includes(value)
}
