import { docJsonToText } from './convert'
import { importToDocJson } from './import'

const MARKDOWN = `# Kyoto in 3 days

A plan for **late November**, see [the map](https://example.com/map).

## Day 1

- Fushimi Inari
- Nishiki market
  - pickles

1. Check in
2. Dinner

- [x] Book the ryokan
- [ ] Buy rail passes

| Place | Opens |
| ----- | ----- |
| Kiyomizu-dera | 6:00 |

\`\`\`ts
const days = 3
\`\`\`

> Leave early.

---

Done ~~later~~ <script>alert(1)</script>
`

describe('@m1.2 C-2.2 importing files as documents', () => {
  it('M1.2-A6 keeps headings, lists, a table, a code block and links from Markdown', () => {
    const json = importToDocJson('markdown', MARKDOWN)
    expect(json.content?.map(node => node.type)).toEqual([
      'heading',
      'paragraph',
      'heading',
      'bulletList',
      'orderedList',
      'taskList',
      'table',
      'codeBlock',
      'blockquote',
      'horizontalRule',
      'paragraph'
    ])
    const [title, intro, , bullets, ordered, tasks, table, code] = json.content ?? []
    expect(title).toMatchObject({ attrs: { level: 1 }, content: [{ text: 'Kyoto in 3 days' }] })
    expect(intro?.content?.find(node => node.text === 'late November')?.marks).toEqual([{ type: 'bold' }])
    const link = intro?.content?.find(node => node.text === 'the map')
    expect(link?.marks?.[0]).toMatchObject({ type: 'link', attrs: { href: 'https://example.com/map' } })
    // 嵌套列表留在它的条目里。
    expect(bullets?.content).toHaveLength(2)
    expect(bullets?.content?.[1]?.content?.map(node => node.type)).toEqual(['paragraph', 'bulletList'])
    expect(ordered?.content).toHaveLength(2)
    expect(tasks?.content?.map(item => [item.attrs?.['checked'], docJsonToText(item)])).toEqual([
      [true, 'Book the ryokan'],
      [false, 'Buy rail passes']
    ])
    expect(table?.content).toHaveLength(2)
    expect(table?.content?.[0]?.content?.map(cell => cell.type)).toEqual(['tableHeader', 'tableHeader'])
    expect(docJsonToText(table?.content?.[1] ?? {})).toContain('Kiyomizu-dera')
    expect(code).toMatchObject({ attrs: { language: 'ts' }, content: [{ text: 'const days = 3' }] })
    // Markdown 里夹带的脚本不进文档。
    expect(JSON.stringify(json)).not.toContain('alert')
    expect(docJsonToText(json)).toContain('Done later')
  })

  it('splits a Markdown list that mixes plain and ticked items into a list of each kind', () => {
    const json = importToDocJson(
      'markdown',
      '- Fushimi Inari\n- Nishiki market\n\n- [x] Book the ryokan\n- [ ] Buy rail passes\n'
    )
    expect(json.content?.map(node => [node.type, node.content?.length])).toEqual([
      ['bulletList', 2],
      ['taskList', 2]
    ])
    expect(docJsonToText(json.content?.[0] ?? {})).toBe('Fushimi Inari\nNishiki market')
    expect(json.content?.[1]?.content?.map(item => item.attrs?.['checked'])).toEqual([true, false])
  })

  it('reads plain text as paragraphs and keeps what looks like markup as text', () => {
    const json = importToDocJson(
      'text',
      '\uFEFFFirst line\r\nsecond line\r\n\r\n\r\n<b>not bold</b> & # not a heading\n'
    )
    expect(json.content?.map(node => node.type)).toEqual(['paragraph', 'paragraph'])
    expect(json.content?.[0]?.content?.map(node => node.type)).toEqual(['text', 'hardBreak', 'text'])
    expect(json.content?.[1]?.content).toEqual([{ type: 'text', text: '<b>not bold</b> & # not a heading' }])
  })

  it('reads HTML through the schema and leaves out anchors and embeds from where it came', () => {
    const json = importToDocJson(
      'html',
      `<html><head><title>x</title><style>p{color:red}</style></head><body>
        <h1>Notes</h1>
        <p>Keep <span data-comment-thread="11111111-1111-4111-8111-111111111111">this</span> text.</p>
        <div data-asset-id="22222222-2222-4222-8222-222222222222"></div>
        <p onclick="steal()"><a href="javascript:alert(1)">click</a></p>
      </body></html>`
    )
    expect(json.content?.map(node => node.type)).toEqual(['heading', 'paragraph', 'paragraph'])
    const text = JSON.stringify(json)
    expect(text).not.toMatch(/comment|assetEmbed|javascript:|onclick|color/)
    expect(docJsonToText(json)).toContain('Keep this text.')
  })

  it('makes an empty document from a file with nothing to read', () => {
    for (const [format, content] of [
      ['markdown', '  \n\n'],
      ['text', ''],
      ['html', '<script>alert(1)</script>']
    ] as const) {
      expect(importToDocJson(format, content)).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
    }
  })
})
