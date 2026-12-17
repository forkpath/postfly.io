import { commentThreadIds, docJsonToText } from './convert'
import { docJsonToHtml, htmlToDocJson } from './html'

describe('@m1.2 doc html', () => {
  it('C-2.2 keeps headings, lists, tables, code, links and task items from HTML', () => {
    const json = htmlToDocJson(`
      <h2>Release notes</h2>
      <p>See <a href="https://example.com/changes">the changes</a> and <strong>ship</strong>.</p>
      <ul><li>one</li><li>two</li></ul>
      <ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>done</p></li></ul>
      <pre><code class="language-ts">const a = 1</code></pre>
      <table><tr><th>Owner</th></tr><tr><td>Mia</td></tr></table>
      <blockquote><p>quoted</p></blockquote>
    `)
    expect(json.content?.map(node => node.type)).toEqual([
      'heading',
      'paragraph',
      'bulletList',
      'taskList',
      'codeBlock',
      'table',
      'blockquote'
    ])
    const link = json.content?.[1]?.content?.find(node => node.marks?.some(mark => mark.type === 'link'))
    expect(link?.marks?.[0]?.attrs).toMatchObject({ href: 'https://example.com/changes' })
    expect(json.content?.[3]?.content?.[0]?.attrs).toMatchObject({ checked: true })
    expect(json.content?.[4]?.attrs).toMatchObject({ language: 'ts' })
    expect(docJsonToText(json)).toContain('Mia')
  })

  it('C-2.2 drops scripts, frames, inline handlers and links that run code', () => {
    const json = htmlToDocJson(`
      <p onclick="steal()">hello <a href="javascript:alert(1)">click</a></p>
      <script>alert(1)</script>
      <iframe src="https://evil.example"></iframe>
      <style>p { color: red }</style>
    `)
    const html = docJsonToHtml(json)
    expect(html).not.toMatch(/script|iframe|onclick|javascript:|style/i)
    expect(docJsonToText(json)).toContain('hello click')
  })

  it('P-2.4 round-trips embedded assets, comment anchors and suggestions through HTML', () => {
    const html = docJsonToHtml({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'review ', marks: [{ type: 'comment', attrs: { threadId: 'thread-9' } }] },
            { type: 'text', text: 'rewrite', marks: [{ type: 'aiSuggestion', attrs: { suggestionId: 's-1' } }] }
          ]
        },
        { type: 'assetEmbed', attrs: { assetId: 'asset-7', title: 'Cover' } },
        { type: 'assetEmbed', attrs: { assetId: 'asset-8', title: null } }
      ]
    })
    expect(html).toContain('data-comment-thread="thread-9"')
    expect(html).toContain('data-ai-suggestion="s-1"')
    expect(html).toContain('data-asset-id="asset-7"')
    const back = htmlToDocJson(html)
    expect(commentThreadIds(back)).toEqual(['thread-9'])
    expect(back.content?.[1]?.attrs).toEqual({ assetId: 'asset-7', title: 'Cover' })
    expect(back.content?.[2]?.attrs).toEqual({ assetId: 'asset-8', title: null })
    const suggestion = back.content?.[0]?.content?.[1]?.marks?.[0]
    expect(suggestion).toEqual({ type: 'aiSuggestion', attrs: { suggestionId: 's-1' } })
  })
})
