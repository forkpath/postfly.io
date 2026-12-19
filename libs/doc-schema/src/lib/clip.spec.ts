import type { DocJson } from './convert'

import { describe, expect, it } from 'vitest'

import { CLIP_MAX_IMAGES, readClip } from './clip'
import { EMPTY_DOC_JSON } from './convert'

const PAGE_URL = 'https://blog.example.test/2026/harbor'
const filler = 'The harbor wakes before the town does, and the boats leave one by one. '.repeat(10)
const asset = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const page = (article: string, head = '') =>
  `<!doctype html><html><head><meta name="postfly-clip" content="page"><title>Harbor at dawn</title>${head}</head>` +
  `<body><nav><a href="/">Home</a><a href="/about">About us</a></nav><article><h1>Harbor at dawn</h1>` +
  `<p>${filler}</p>${article}<p>${filler}</p></article><footer>All rights reserved</footer></body></html>`
const selection = (html: string) =>
  `<!doctype html><html><head><meta name="postfly-clip" content="selection"><title>T</title></head><body>${html}</body></html>`

function types(json: DocJson): string[] {
  return [json.type ?? '', ...(json.content ?? []).flatMap(types)]
}
function text(json: DocJson): string {
  return (json.text ?? '') + (json.content ?? []).map(text).join(' ')
}
const everything = (count: number) => new Map(Array.from({ length: count }, (_, i) => [i, { assetId: asset(i + 1) }]))

describe('@m1.3 C-1.3 reading a clipped page', () => {
  it('M1.3-A4 keeps headings, lists, quotes, code, tables and links, and embeds each image where it stood', () => {
    const draft = readClip(
      page(
        `<h2>Morning</h2><ul><li>nets</li><li>crates</li></ul><ol><li>first</li></ol>` +
          `<blockquote><p>Red sky at morning</p></blockquote><pre><code>tide --high</code></pre>` +
          `<table><tr><th>Boat</th><th>Catch</th></tr><tr><td>Ada</td><td>12</td></tr></table>` +
          `<p>See <a href="https://example.test/tides">the tide table</a>.</p>` +
          `<p>before <img src="/img/one.png" alt="One"> after</p>` +
          `<figure><img src="https://cdn.example.test/two.jpg"><figcaption>Two boats</figcaption></figure>` +
          `<img src="three.webp"><img src="//cdn.example.test/four.gif" alt=" Four "><img src="https://cdn.example.test/five.png">`
      ),
      PAGE_URL
    )

    expect(draft.mode).toBe('page')
    expect(draft.title).toBe('Harbor at dawn')
    expect(draft.images).toEqual([
      { index: 0, url: 'https://blog.example.test/img/one.png', alt: 'One' },
      { index: 1, url: 'https://cdn.example.test/two.jpg', alt: null },
      { index: 2, url: 'https://blog.example.test/2026/three.webp', alt: null },
      { index: 3, url: 'https://cdn.example.test/four.gif', alt: 'Four' },
      { index: 4, url: 'https://cdn.example.test/five.png', alt: null }
    ])

    const json = draft.build(
      new Map(draft.images.map(image => [image.index, { assetId: asset(image.index + 1), title: image.alt }]))
    )
    const found = types(json)
    for (const type of [
      'heading',
      'bulletList',
      'orderedList',
      'blockquote',
      'codeBlock',
      'table',
      'tableHeader',
      'tableCell'
    ]) {
      expect(found, type).toContain(type)
    }
    const embeds = (json.content ?? []).filter(node => node.type === 'assetEmbed').map(node => node.attrs)
    expect(embeds).toEqual([
      { assetId: asset(1), title: 'One' },
      { assetId: asset(2), title: null },
      { assetId: asset(3), title: null },
      { assetId: asset(4), title: 'Four' },
      { assetId: asset(5), title: null }
    ])
    const body = text(json)
    expect(body).toContain('Red sky at morning')
    expect(body).toContain('tide --high')
    expect(body).toContain('Two boats')
    // The site's menu and footer are not part of the article.
    expect(body).not.toContain('About us')
    expect(body).not.toContain('All rights reserved')
    expect(JSON.stringify(json)).toContain('"href":"https://example.test/tides"')
    // The text around an inline image stays in order.
    const order = (json.content ?? []).map(node => (node.type === 'assetEmbed' ? '#' : text(node).trim()))
    const at = order.indexOf('#')
    expect([order[at - 1], order[at + 1]]).toEqual(['before', 'after'])
  })

  it('M1.3-A5 never carries scripts, handlers, styles, frames or script links into the document', () => {
    const hostile =
      `<script>steal()</script><p onclick="steal()">Click <a href="javascript:steal()">here</a></p>` +
      `<img src="https://cdn.example.test/x.png" onerror="steal()"><iframe src="https://evil.test"></iframe>` +
      `<style>p{background:url(https://evil.test/t)}</style><object data="x.swf"></object>` +
      `<svg><script>steal()</script></svg><form action="https://evil.test"><input name="q"></form>`
    for (const draft of [
      readClip(page(hostile, '<script>steal()</script>'), PAGE_URL),
      readClip(selection(hostile), PAGE_URL)
    ]) {
      const json = JSON.stringify(draft.build(everything(draft.images.length)))
      for (const forbidden of ['steal', 'javascript:', 'onerror', 'onclick', 'evil.test', '<script', 'iframe']) {
        expect(json, forbidden).not.toContain(forbidden)
      }
      expect(json).toContain('Click')
    }
  })

  it('does not let a page forge an embedded asset, an image slot or a comment anchor', () => {
    const draft = readClip(
      selection(
        `<div data-asset-id="${asset(99)}" data-title="theirs"></div><div data-clip-image="0"></div>` +
          `<p><span data-comment-thread="thread-1">anchored</span></p><img src="https://cdn.example.test/real.png">`
      ),
      PAGE_URL
    )
    expect(draft.images).toHaveLength(1)
    const json = draft.build(new Map([[0, { assetId: asset(1), title: '"><script>x</script>' }]]))
    const embeds = (json.content ?? []).filter(node => node.type === 'assetEmbed')
    expect(embeds).toEqual([{ type: 'assetEmbed', attrs: { assetId: asset(1), title: '"><script>x</script>' } }])
    expect(JSON.stringify(json)).not.toContain('comment')
    expect(text(json)).toContain('anchored')
    // An id that is not an id is never written into the document.
    expect(types(draft.build(new Map([[0, { assetId: 'x" onload="y' }]])))).not.toContain('assetEmbed')
  })

  it('keeps a selection exactly as selected, without looking for an article', () => {
    const draft = readClip(selection('<h3>Just this</h3><p>and <strong>this</strong></p>'), PAGE_URL)
    expect(draft.mode).toBe('selection')
    expect(draft.title).toBeNull()
    const json = draft.build(new Map())
    expect(types(json)).toEqual(['doc', 'heading', 'text', 'paragraph', 'text', 'text'])
    expect(text(json)).toContain('Just this')
  })

  it('keeps a page too short to be an article, without its menus', () => {
    const draft = readClip(
      '<html><head><title>Short</title></head><body><nav>Menu entry</nav><p>One short line.</p></body></html>',
      PAGE_URL
    )
    expect(draft.mode).toBe('page')
    expect(draft.title).toBe('Short')
    const body = text(draft.build(new Map()))
    expect(body).toContain('One short line.')
    expect(body).not.toContain('Menu entry')
  })

  it('finds lazy-loaded images, repeats one asset for a repeated image, and skips spacers and unusable addresses', () => {
    const draft = readClip(
      selection(
        `<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/lazy.jpg">` +
          `<img data-original="https://cdn.example.test/orig.png"><img src="/lazy.jpg">` +
          `<img src="https://t.example.test/pixel.gif" width="1" height="1">` +
          `<img src="blob:https://blog.example.test/1"><img src="file:///etc/passwd"><img><img src="ftp://x.test/a.png">` +
          `<img src="data:image/png;base64,iVBORw0KGgo=" alt="inline">`
      ),
      PAGE_URL
    )
    expect(draft.images).toEqual([
      { index: 0, url: 'https://blog.example.test/lazy.jpg', alt: null },
      { index: 1, url: 'https://cdn.example.test/orig.png', alt: null },
      { index: 2, url: 'data:image/png;base64,iVBORw0KGgo=', alt: 'inline' }
    ])
    const embeds = (draft.build(everything(3)).content ?? []).map(node => node.attrs?.['assetId'])
    expect(embeds).toEqual([asset(1), asset(2), asset(1), asset(3)])
  })

  it('leaves out images that did not become assets, and those past the limit', () => {
    const many = Array.from({ length: CLIP_MAX_IMAGES + 5 }, (_, i) => `<img src="https://cdn.example.test/${i}.png">`)
    const draft = readClip(selection(`<p>text</p>${many.join('')}`), PAGE_URL)
    expect(draft.images).toHaveLength(CLIP_MAX_IMAGES)
    const json = draft.build(new Map([[3, { assetId: asset(4) }]]))
    expect((json.content ?? []).filter(node => node.type === 'assetEmbed')).toHaveLength(1)
    expect(text(json)).toContain('text')
  })

  it('reads relative addresses only against a web page, and gives an empty document for an empty clip', () => {
    expect(readClip(selection('<img src="/a.png"><img src="https://cdn.example.test/b.png">'), null).images).toEqual([
      { index: 0, url: 'https://cdn.example.test/b.png', alt: null }
    ])
    expect(readClip(selection('<img src="/a.png">'), 'file:///Users/me/page.html').images).toEqual([])
    expect(readClip(selection(''), PAGE_URL).build(new Map())).toEqual(EMPTY_DOC_JSON)
    expect(readClip('', null).build(new Map())).toEqual(EMPTY_DOC_JSON)
    expect(readClip('\uFEFFplain words, no markup', null).build(new Map()).content?.[0]?.type).toBe('paragraph')
  })
})
