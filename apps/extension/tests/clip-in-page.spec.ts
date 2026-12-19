import { afterEach, describe, expect, it } from 'vitest'

import { WEB_CLIP_META_NAME } from '@libs/asset-contract'

import { readClipInPage } from '~/lib/capture/clip'

const MAX = 1024 * 1024

function show(body: string, title = 'Harbor <at> "dawn"'): void {
  document.title = title
  document.body.innerHTML = body
}

function select(selector: string): void {
  const range = document.createRange()
  range.selectNodeContents(document.querySelector(selector) as Element)
  const selection = getSelection() as Selection
  selection.removeAllRanges()
  selection.addRange(range)
}

function htmlOf(read: ReturnType<typeof readClipInPage>): string {
  if (!read.ok) throw new Error(`not read: ${read.reason}`)
  return read.html
}

afterEach(() => {
  getSelection()?.removeAllRanges()
  document.body.innerHTML = ''
})

describe('@m1.3 C-1.3 taking a snapshot inside the page', () => {
  it('copies the whole page as a still document that says it is a page', () => {
    show(
      '<article><h1>Harbor</h1><p onclick="steal()">Boats <a href="/tides?x=1">leave</a>.</p>' +
        '<img src="/img/a.png" srcset="/img/a-2x.png 2x" sizes="100vw" onerror="steal()">' +
        '<img srcset="/img/lazy.png 1x, /img/lazy-2x.png 2x"><a href="javascript:steal()">bad</a>' +
        '<script>steal()</script><style>p{color:red}</style><iframe src="https://evil.test"></iframe></article>'
    )
    const html = htmlOf(readClipInPage('page', MAX, WEB_CLIP_META_NAME))

    expect(html.startsWith('<!doctype html><html><head><meta charset="utf-8">')).toBe(true)
    expect(html).toContain(`<meta name="${WEB_CLIP_META_NAME}" content="page">`)
    expect(html).toContain('<title>Harbor &lt;at&gt; &quot;dawn&quot;</title>')
    expect(html).toContain('<h1>Harbor</h1>')
    // Addresses are written out in full; responsive variants are dropped.
    const origin = location.origin
    expect(html).toContain(`<a href="${origin}/tides?x=1">leave</a>`)
    expect(html).toContain(`<img src="${origin}/img/a.png">`)
    expect(html).toContain(`<img src="${origin}/img/lazy.png">`)
    // Nothing that runs or loads is copied.
    for (const forbidden of ['steal', '<script', '<style', '<iframe', 'srcset', 'onclick', 'onerror', 'javascript:']) {
      expect(html, forbidden).not.toContain(forbidden)
    }
    // The page itself is untouched.
    expect(document.querySelector('script')).not.toBeNull()
    expect(document.querySelector('p')?.getAttribute('onclick')).toBe('steal()')
  })

  it('copies only what is selected and says it is a selection', () => {
    show('<p id="a">Not this</p><div id="b"><h2>Just this</h2><p>and <strong>this</strong></p></div><p>nor this</p>')
    select('#b')
    const html = htmlOf(readClipInPage('selection', MAX, WEB_CLIP_META_NAME))

    expect(html).toContain(`<meta name="${WEB_CLIP_META_NAME}" content="selection">`)
    expect(html).toContain('<body><h2>Just this</h2><p>and <strong>this</strong></p></body>')
    expect(html).not.toContain('Not this')
    expect(html).not.toContain('nor this')
  })

  it('reports nothing to read: no selection, an empty page', () => {
    show('<p>Text</p>')
    expect(readClipInPage('selection', MAX, WEB_CLIP_META_NAME)).toEqual({ ok: false, reason: 'unreadable' })
    show('   <script>only()</script>')
    expect(readClipInPage('page', MAX, WEB_CLIP_META_NAME)).toEqual({ ok: false, reason: 'unreadable' })
    // A page that is only a picture is still worth saving.
    show('<img src="/only.png">')
    expect(readClipInPage('page', MAX, WEB_CLIP_META_NAME).ok).toBe(true)
  })

  it('refuses a page larger than the limit', () => {
    show(`<p>${'x'.repeat(5000)}</p>`)
    expect(readClipInPage('page', 1000, WEB_CLIP_META_NAME)).toEqual({ ok: false, reason: 'tooLarge' })
    expect(readClipInPage('page', 10_000, WEB_CLIP_META_NAME).ok).toBe(true)
  })
})
