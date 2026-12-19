import type { WebClipMode } from '@libs/asset-contract'

/** What reading a page or a selection gives back. It crosses the extension boundary as JSON. */
export type ClipRead =
  | { readonly ok: true; readonly html: string }
  | { readonly ok: false; readonly reason: 'tooLarge' | 'unreadable' }

/**
 * Takes a snapshot of the page, or of what is selected in it, as one HTML document. It runs inside
 * the page (injected with `scripting.executeScript`), so it must stay self-contained: only its
 * source text is sent there.
 *
 * The snapshot is a still copy: scripts, styles, frames and event handlers are left out, and
 * image and link addresses are written out in full so they mean the same anywhere. The server
 * reads the article out of it; nothing in it is ever run.
 */
export function readClipInPage(mode: WebClipMode, maxBytes: number, metaName: string): ClipRead {
  try {
    const root = document.createElement('div')
    if (mode === 'selection') {
      const selection = getSelection()
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return { ok: false, reason: 'unreadable' }
      for (let index = 0; index < selection.rangeCount; index++) {
        root.append(selection.getRangeAt(index).cloneContents())
      }
    } else {
      if (!document.body) return { ok: false, reason: 'unreadable' }
      for (const child of document.body.childNodes) root.append(child.cloneNode(true))
    }
    for (const element of root.querySelectorAll('script,style,noscript,template,iframe,frame,object,embed,link')) {
      element.remove()
    }
    if (!root.textContent?.trim() && !root.querySelector('img')) return { ok: false, reason: 'unreadable' }
    const absolute = (value: string | null): string | null => {
      if (!value) return null
      try {
        return new URL(value, document.baseURI).href
      } catch {
        return null
      }
    }
    for (const element of root.querySelectorAll('*')) {
      for (const attribute of [...element.attributes]) {
        if (attribute.name.toLowerCase().startsWith('on')) element.removeAttribute(attribute.name)
      }
    }
    for (const image of root.querySelectorAll('img')) {
      // The first candidate of `srcset` stands in when there is no `src` (lazy or responsive images).
      const candidate =
        image.getAttribute('src') ??
        image
          .getAttribute('srcset')
          ?.trim()
          .split(/[\s,]+/)[0] ??
        null
      const address = absolute(candidate)
      if (address) image.setAttribute('src', address)
      image.removeAttribute('srcset')
      image.removeAttribute('sizes')
    }
    for (const link of root.querySelectorAll('a[href]')) {
      const address = absolute(link.getAttribute('href'))
      if (address && /^(https?|mailto):/i.test(address)) link.setAttribute('href', address)
      else link.removeAttribute('href')
    }

    const text = (value: string) =>
      value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    const html =
      '<!doctype html><html><head><meta charset="utf-8">' +
      `<meta name="${text(metaName)}" content="${mode}">` +
      `<title>${text(document.title)}</title></head><body>${root.innerHTML}</body></html>`
    if (new Blob([html]).size > maxBytes) return { ok: false, reason: 'tooLarge' }
    return { ok: true, html }
  } catch {
    return { ok: false, reason: 'unreadable' }
  }
}

const FILENAME_MAX_LENGTH = 120
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f<>:"/\\|?*]+/g

/** A file name for the snapshot: the page's title, else its host, else the time of the clip. */
export function clipFilename(pageTitle: string | null, pageUrl: string | null, createdAt: number): string {
  let host: string
  try {
    host = pageUrl ? new URL(pageUrl).hostname : ''
  } catch {
    host = ''
  }
  const stem = (pageTitle ?? '').replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim().slice(0, FILENAME_MAX_LENGTH).trim()
  return `${stem || host || `clip-${createdAt}`}.html`
}
