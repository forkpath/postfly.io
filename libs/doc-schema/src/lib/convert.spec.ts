import type { DocJson } from './convert'

import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'

import {
  commentThreadIds,
  countWords,
  docJsonToState,
  docJsonToText,
  docStateToJson,
  EMPTY_DOC_JSON,
  normalizeDocJson,
  restoreDocState,
  yDocToDocJson
} from './convert'

const paragraph = (text: string, marks?: DocJson['marks']): DocJson => ({
  type: 'paragraph',
  content: [{ type: 'text', text, ...(marks ? { marks } : {}) }]
})

const sample: DocJson = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Launch plan' }] },
    paragraph('Ship on Friday', [{ type: 'comment', attrs: { threadId: 'thread-1' } }]),
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [paragraph('write copy')] },
        { type: 'listItem', content: [paragraph('record demo')] }
      ]
    },
    {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            { type: 'tableHeader', content: [paragraph('Owner')] },
            { type: 'tableHeader', content: [paragraph('Due')] }
          ]
        }
      ]
    },
    { type: 'assetEmbed', attrs: { assetId: 'asset-1', title: 'Teaser clip' } },
    { type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'pnpm build' }] }
  ]
}

describe('@m1.2 doc conversion', () => {
  it('P-2.4 keeps structure through the stored Yjs state', () => {
    const json = docStateToJson(docJsonToState(sample))
    expect(docJsonToText(json)).toBe(docJsonToText(sample))
    expect(json.content?.map(node => node.type)).toEqual([
      'heading',
      'paragraph',
      'bulletList',
      'table',
      'assetEmbed',
      'codeBlock'
    ])
    expect(json.content?.[4]?.attrs).toMatchObject({ assetId: 'asset-1', title: 'Teaser clip' })
    expect(commentThreadIds(json)).toEqual(['thread-1'])
  })

  it('M1.2-A5 restores an earlier state as edits a connected peer receives and merges', () => {
    const saved = docJsonToState(sample)
    const live = new Doc()
    const peer = new Doc()
    applyUpdate(live, saved)
    // After the version was saved, the text moved on, and a peer is connected.
    live.getXmlFragment('default').delete(0, 2)
    applyUpdate(peer, encodeStateAsUpdate(live))
    expect(docJsonToText(yDocToDocJson(peer))).not.toContain('Launch plan')

    const origins: unknown[] = []
    const updates: Uint8Array[] = []
    live.on('update', (update: Uint8Array, origin: unknown) => {
      updates.push(update)
      origins.push(origin)
    })
    restoreDocState(live, saved, 'restore')

    expect(yDocToDocJson(live)).toEqual(docStateToJson(saved))
    expect(origins).toEqual(['restore'])
    // The peer gets there by applying the one update, without reloading anything.
    for (const update of updates) applyUpdate(peer, update)
    expect(yDocToDocJson(peer)).toEqual(docStateToJson(saved))

    // Restoring what is already there changes nothing.
    restoreDocState(live, saved, 'restore')
    expect(updates).toHaveLength(1)
  })

  it('P-2.4 merges edits made from the same stored state on two devices', () => {
    const state = docJsonToState(sample)
    const left = new Doc()
    const right = new Doc()
    applyUpdate(left, state)
    applyUpdate(right, state)
    left.getXmlFragment('default').delete(0, 1)
    right.getXmlFragment('default').delete(5, 1)
    applyUpdate(left, encodeStateAsUpdate(right))
    applyUpdate(right, encodeStateAsUpdate(left))
    const merged = docStateToJson(encodeStateAsUpdate(left))
    expect(merged).toEqual(docStateToJson(encodeStateAsUpdate(right)))
    expect(merged.content?.map(node => node.type)).toEqual(['paragraph', 'bulletList', 'table', 'assetEmbed'])
  })

  it('reads an empty state as an empty document', () => {
    expect(docStateToJson(new Uint8Array())).toEqual(EMPTY_DOC_JSON)
    expect(docJsonToText(EMPTY_DOC_JSON)).toBe('')
  })

  it('refuses content the schema does not allow', () => {
    expect(() => normalizeDocJson({ type: 'doc', content: [{ type: 'script' }] })).toThrow()
    expect(() => docJsonToState({ type: 'doc', content: [{ type: 'text', text: 'bare text' }] })).toThrow()
  })

  it('P-2.4 extracts one line per block for search', () => {
    expect(docJsonToText(sample).split('\n')).toEqual([
      'Launch plan',
      'Ship on Friday',
      'write copy',
      'record demo',
      'Owner',
      'Due',
      'Teaser clip',
      'pnpm build'
    ])
  })

  it('counts CJK characters one by one and other scripts by word', () => {
    expect(countWords('')).toBe(0)
    expect(countWords("Don't ship half-done work")).toBe(4)
    expect(countWords('收如细流，发如飞瀑。')).toBe(8)
    expect(countWords('Postfly 第一版 v1')).toBe(5)
  })

  it('lists only the comment threads still anchored', () => {
    expect(commentThreadIds({ type: 'doc', content: [paragraph('no comments')] })).toEqual([])
  })
})
