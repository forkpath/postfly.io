import { DOC_MARK_TYPES, DOC_NODE_TYPES } from './doc-schema'
import { createDocSchema } from './extensions'

describe('@m1.2 doc extensions', () => {
  const schema = createDocSchema()

  it('P-2.4 produces exactly the node and mark types the schema version lists', () => {
    expect(Object.keys(schema.nodes).sort()).toEqual([...DOC_NODE_TYPES].sort())
    expect(Object.keys(schema.marks).sort()).toEqual([...DOC_MARK_TYPES].sort())
  })

  it('P-2.4 accepts a document that uses every block type', () => {
    const cell = (type: string, text: string) => ({
      type,
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
    })
    const node = schema.nodeFromJSON({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'plain ' },
            { type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
            { type: 'hardBreak' },
            {
              type: 'text',
              text: 'noted',
              marks: [
                { type: 'comment', attrs: { threadId: 't1' } },
                { type: 'comment', attrs: { threadId: 't2' } },
                { type: 'bold' }
              ]
            }
          ]
        },
        { type: 'bulletList', content: [cell('listItem', 'one')] },
        { type: 'orderedList', content: [cell('listItem', 'first')] },
        { type: 'taskList', content: [{ ...cell('taskItem', 'todo'), attrs: { checked: true } }] },
        { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'quoted' }] }] },
        { type: 'codeBlock', attrs: { language: 'ts' }, content: [{ type: 'text', text: 'const a = 1' }] },
        { type: 'horizontalRule' },
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: [cell('tableHeader', 'h')] },
            { type: 'tableRow', content: [cell('tableCell', 'c')] }
          ]
        },
        { type: 'assetEmbed', attrs: { assetId: 'a1', title: 'Clip' } }
      ]
    })
    expect(() => node.check()).not.toThrow()
    // 两条评论线程可以落在同一段文字上。
    const marks = node
      .child(1)
      .child(3)
      .marks.map(mark => `${mark.type.name}:${String(mark.attrs['threadId'] ?? '')}`)
    expect(marks.filter(mark => mark.startsWith('comment:')).sort()).toEqual(['comment:t1', 'comment:t2'])
  })

  it('P-2.4 rejects node types outside the list', () => {
    expect(() => schema.nodeFromJSON({ type: 'doc', content: [{ type: 'iframe' }] })).toThrow()
  })
})
