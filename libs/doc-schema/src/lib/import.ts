import type { DocJson } from './convert'
import type { Tokens } from 'marked'

import { Marked } from 'marked'

import { EMPTY_DOC_JSON, normalizeDocJson } from './convert'
import { htmlToDocJson } from './html'

/** The kinds of file that can be turned into a document. */
export type DocImportFormat = 'markdown' | 'text' | 'html'

/**
 * Markdown with the GitHub additions (tables, task lists, strikethrough). Raw HTML inside the
 * Markdown goes through the same schema filter as an HTML import, so it cannot carry code either.
 */
const markdown = new Marked({ gfm: true, breaks: false, async: false })
markdown.use({
  renderer: {
    // Task lists are their own node in the schema, with the tick as an attribute, not a checkbox.
    // Markdown lets ticked and plain items share one list; here each run becomes a list of its kind.
    list(this: { parser: { parse(tokens: Tokens.Generic[]): string } }, token: Tokens.List): string | false {
      if (!token.items.some(item => item.task)) return false
      const runs: Tokens.ListItem[][] = []
      for (const item of token.items) {
        const run = runs[runs.length - 1]
        if (run && run[0]?.task === item.task) run.push(item)
        else runs.push([item])
      }
      return runs
        .map(run => {
          const task = run[0]?.task === true
          const items = run.map(item => {
            const body = this.parser.parse(item.tokens.filter(child => child.type !== 'checkbox'))
            return task
              ? `<li data-type="taskItem" data-checked="${item.checked ? 'true' : 'false'}">${body}</li>`
              : `<li>${body}</li>`
          })
          if (task) return `<ul data-type="taskList">${items.join('')}</ul>`
          return token.ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`
        })
        .join('')
    },
    // Without the line break the default renderer leaves at the end of every code block.
    code(token: Tokens.Code): string {
      const language = /^[\w+#.-]+/.exec(token.lang ?? '')?.[0]
      const attribute = language ? ` class="language-${language}"` : ''
      return `<pre><code${attribute}>${escapeHtml(token.text.replace(/\n$/, ''))}</code></pre>`
    }
  }
})

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Plain text: blank lines separate paragraphs, single line breaks stay line breaks. */
function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map(block => block.replace(/^\n+|\n+$/g, ''))
    .filter(block => block.trim() !== '')
    .map(block => `<p>${block.split('\n').map(escapeHtml).join('<br>')}</p>`)
    .join('')
}

/** Comment anchors and embedded assets belong to the place a text came from, not to the copy. */
function withoutForeignReferences(node: DocJson): DocJson | null {
  if (node.type === 'assetEmbed') return null
  const next: DocJson = { ...node }
  if (node.marks) {
    const marks = node.marks.filter(mark => mark.type !== 'comment')
    if (marks.length > 0) next.marks = marks
    else delete next.marks
  }
  if (node.content) {
    next.content = node.content.flatMap(child => {
      const kept = withoutForeignReferences(child)
      return kept ? [kept] : []
    })
  }
  return next
}

/**
 * Reads an uploaded Markdown, text or HTML file into a document. Only what the schema knows
 * survives; a file with nothing readable in it becomes an empty document.
 */
export function importToDocJson(format: DocImportFormat, content: string): DocJson {
  const source = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const html =
    format === 'markdown' ? (markdown.parse(source) as string) : format === 'text' ? textToHtml(source) : source
  if (html.trim() === '') return EMPTY_DOC_JSON
  const json = withoutForeignReferences(htmlToDocJson(html))
  if (!json?.content?.length) return EMPTY_DOC_JSON
  return normalizeDocJson(json)
}
