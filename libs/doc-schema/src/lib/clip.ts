import type { DocJson } from './convert'

import { Readability } from '@mozilla/readability'
import { Window } from 'happy-dom'

import { EMPTY_DOC_JSON, normalizeDocJson } from './convert'
import { htmlToDocJson } from './html'

/** The most images of one clipped page that become assets; the rest are left out. */
export const CLIP_MAX_IMAGES = 30
/** How a snapshot says what it holds: `<meta name="postfly-clip" content="page|selection">`. */
export const CLIP_META_NAME = 'postfly-clip'
export type ClipMode = 'page' | 'selection'

/** An image the clipped text shows, in reading order. `index` names it when the document is built. */
export interface ClipImage {
  readonly index: number
  /** An http(s) address, or a `data:image/...` address for an image the page carried inline. */
  readonly url: string
  readonly alt: string | null
}

export interface ClipDraft {
  readonly mode: ClipMode
  /** The article's own title when the page has one. */
  readonly title: string | null
  readonly images: readonly ClipImage[]
  /**
   * The document, with each image that became an asset embedded where it stood. Images missing
   * from `embeds` are left out.
   */
  build(embeds: ReadonlyMap<number, { assetId: string; title?: string | null }>): DocJson
}

// Chrome around the text that is not part of it, removed when the page has no recognisable article.
const CHROME = 'script,style,noscript,template,iframe,frame,object,embed,nav,header,footer,aside,form,dialog,svg,canvas'
// References that belong to another document; a web page must not be able to forge them.
// Never part of an article, wherever they stand.
const MENUS = 'nav,form,dialog,svg,canvas'
const FOREIGN_ATTRIBUTES = ['data-asset-id', 'data-clip-image', 'data-comment-thread']
const LAZY_SOURCES = ['data-src', 'data-original', 'data-lazy-src', 'data-actualsrc']
const PLACEHOLDER = /<div data-clip-image="(\d+)"><\/div>/g

/** A DOM that never runs the page's scripts and never loads anything the page names. */
function parse(html: string, url: string | null): Window {
  const window = new Window({
    url: url ?? 'about:blank',
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
      navigation: {
        disableMainFrameNavigation: true,
        disableChildFrameNavigation: true,
        disableChildPageNavigation: true
      }
    }
  })
  window.document.write(html)
  return window
}

function webBase(url: string | null): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null
}

function imageAddress(raw: string | null, base: string | null): string | null {
  const value = raw?.trim()
  if (!value) return null
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(value)) return value
  try {
    const url = base ? new URL(value, base) : new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

/** A tracking pixel or spacer says so in its own size. */
function isSpacer(image: { getAttribute(name: string): string | null }): boolean {
  return ['width', 'height'].some(name => {
    const size = Number(image.getAttribute(name))
    return Number.isFinite(size) && image.getAttribute(name) !== null && size < 16
  })
}

/**
 * Reads a clipped web page or selection. For a whole page only the article is kept (title bar,
 * menus, comments and ads are left out); a selection is kept as selected. Nothing of the page is
 * executed or loaded, and only what the document schema knows survives `build`.
 */
export function readClip(snapshot: string, pageUrl: string | null): ClipDraft {
  const base = webBase(pageUrl)
  const source = parse(snapshot.replace(/^\uFEFF/, ''), base)
  let window = source
  try {
    const marker = source.document.querySelector(`meta[name="${CLIP_META_NAME}"]`)?.getAttribute('content')
    const mode: ClipMode = marker === 'selection' ? 'selection' : 'page'
    let title: string | null = null
    if (mode === 'page') {
      const pageTitle = source.document.title.trim() || null
      // Readability rewrites the document it is given, which is fine: the snapshot itself is kept in storage.
      const article = new Readability(source.document as unknown as Document, { charThreshold: 200 }).parse()
      title = article?.title?.trim() || pageTitle
      if (article?.content) {
        window = parse(`<!doctype html><html><body>${article.content}</body></html>`, base)
      } else {
        for (const element of source.document.querySelectorAll(CHROME)) element.remove()
      }
    }
    const body = window.document.body
    // Readability gives a very short page back whole, menus included.
    if (mode === 'page') for (const element of body.querySelectorAll(MENUS)) element.remove()
    for (const element of body.querySelectorAll('script,style,noscript,template,iframe,frame,object,embed')) {
      element.remove()
    }
    for (const attribute of FOREIGN_ATTRIBUTES) {
      for (const element of body.querySelectorAll(`[${attribute}]`)) element.removeAttribute(attribute)
    }

    const images: ClipImage[] = []
    const seen = new Map<string, number>()
    for (const image of body.querySelectorAll('img')) {
      const lazy = LAZY_SOURCES.map(name => imageAddress(image.getAttribute(name), base)).find(Boolean) ?? null
      const direct = imageAddress(image.getAttribute('src'), base)
      // Lazy-loading pages put a tiny inline placeholder in `src` and the real address elsewhere.
      const url = lazy && (!direct || direct.startsWith('data:')) ? lazy : direct
      if (!url || isSpacer(image)) {
        image.remove()
        continue
      }
      let index = seen.get(url)
      if (index === undefined) {
        if (images.length >= CLIP_MAX_IMAGES) {
          image.remove()
          continue
        }
        index = images.length
        seen.set(url, index)
        images.push({ index, url, alt: image.getAttribute('alt')?.trim() || null })
      }
      const placeholder = window.document.createElement('div')
      placeholder.setAttribute('data-clip-image', String(index))
      image.replaceWith(placeholder)
    }
    const html = body.innerHTML

    return {
      mode,
      title,
      images,
      build(embeds) {
        const embedded = html.replace(PLACEHOLDER, (_match, index: string) => {
          const embed = embeds.get(Number(index))
          if (!embed || !/^[A-Za-z0-9_-]+$/.test(embed.assetId)) return ''
          const label = (embed.title ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
          return `<div data-asset-id="${embed.assetId}"${label ? ` data-title="${label}"` : ''}></div>`
        })
        if (embedded.trim() === '') return EMPTY_DOC_JSON
        const json = htmlToDocJson(embedded)
        return json.content?.length ? normalizeDocJson(json) : EMPTY_DOC_JSON
      }
    }
  } finally {
    void source.happyDOM.close()
    if (window !== source) void window.happyDOM.close()
  }
}
