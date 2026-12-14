import { DOC_MARK_TYPES, DOC_NODE_TYPES, DOC_SCHEMA_VERSION, isDocMarkType, isDocNodeType } from '../index'

describe('@m0 doc schema', () => {
  it('pins the schema version', () => {
    expect(DOC_SCHEMA_VERSION).toBe(1)
  })

  it('lists every node and mark once', () => {
    expect(new Set(DOC_NODE_TYPES).size).toBe(DOC_NODE_TYPES.length)
    expect(new Set(DOC_MARK_TYPES).size).toBe(DOC_MARK_TYPES.length)
  })

  it('recognizes known types only', () => {
    expect(isDocNodeType('assetEmbed')).toBe(true)
    expect(isDocNodeType('script')).toBe(false)
    expect(isDocMarkType('aiSuggestion')).toBe(true)
    expect(isDocMarkType('underline')).toBe(false)
  })
})
