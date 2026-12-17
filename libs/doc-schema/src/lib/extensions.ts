import type { Extensions } from '@tiptap/core'
import type { Schema } from '@tiptap/pm/model'

import { getSchema, Mark, mergeAttributes, Node } from '@tiptap/core'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import StarterKit from '@tiptap/starter-kit'

/** Protocols a link in a document may use. Anything else (javascript:, data:, …) is dropped on parse. */
export const DOC_LINK_PROTOCOLS = ['http', 'https', 'mailto'] as const

/**
 * An asset from the library placed in the text. Only the asset id is stored; clients ask for a signed
 * address when they render it, so no expiring link ever ends up in the document.
 */
export const AssetEmbed = Node.create({
  name: 'assetEmbed',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      assetId: {
        default: null,
        parseHTML: element => element.getAttribute('data-asset-id'),
        renderHTML: attributes => ({ 'data-asset-id': attributes['assetId'] as string | null })
      },
      title: {
        default: null,
        parseHTML: element => element.getAttribute('data-title'),
        renderHTML: attributes => (attributes['title'] ? { 'data-title': attributes['title'] as string } : {})
      }
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-asset-id]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'asset-embed' }, HTMLAttributes)]
  }
})

/**
 * Anchors a comment thread to a stretch of text. The thread itself lives in PostgreSQL; the mark only
 * carries its id and moves with the text. Threads may overlap, so the mark does not exclude itself.
 */
export const CommentMark = Mark.create({
  name: 'comment',
  inclusive: false,
  excludes: '',

  addAttributes() {
    return {
      threadId: {
        default: null,
        parseHTML: element => element.getAttribute('data-comment-thread'),
        renderHTML: attributes => ({ 'data-comment-thread': attributes['threadId'] as string | null })
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-comment-thread]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  }
})

/** Text an AI rewrite proposes, waiting for the author to accept or reject it. Placeholder until M2.2. */
export const AiSuggestionMark = Mark.create({
  name: 'aiSuggestion',
  inclusive: false,

  addAttributes() {
    return {
      suggestionId: {
        default: null,
        parseHTML: element => element.getAttribute('data-ai-suggestion'),
        renderHTML: attributes => ({ 'data-ai-suggestion': attributes['suggestionId'] as string | null })
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-ai-suggestion]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  }
})

/**
 * The one extension list every side builds its editor or converter from: the web and desktop editor,
 * the mobile WebView, and the server-side import, indexing and rollback code. Undo history is left out
 * because collaborative documents take theirs from Yjs.
 */
export function createDocExtensions(): Extensions {
  return [
    StarterKit.configure({
      undoRedo: false,
      underline: false,
      heading: { levels: [1, 2, 3, 4] },
      link: { openOnClick: false, autolink: true, protocols: [...DOC_LINK_PROTOCOLS] }
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    AssetEmbed,
    CommentMark,
    AiSuggestionMark
  ]
}

/** The ProseMirror schema those extensions produce, for code that converts without an editor. */
export function createDocSchema(): Schema {
  return getSchema(createDocExtensions())
}
