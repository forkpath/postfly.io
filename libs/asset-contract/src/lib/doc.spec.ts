import {
  ASSET_TITLE_MAX_LENGTH,
  assetTypeFromMime,
  COLLAB_COLORS,
  collabColor,
  collabDocumentName,
  createDocReqSchema,
  DOC_IMPORT_ACCEPT,
  DOC_IMPORT_MAX_LENGTH,
  DOC_MIME,
  docImportFormatOf,
  docImportTitleOf,
  docRoleCanEdit,
  importDocReqSchema,
  parseCollabDocumentName,
  setDocMemberReqSchema,
  strongerDocRole,
  updateDocReqSchema
} from '../index'

const DOC_ID = '0b0e8c1e-6d0b-4c57-9a55-0c5f1a3f8a10'

describe('@m1.2 doc contract', () => {
  it('P-2.4 keeps the stronger of two roles and lets everyone but viewers edit', () => {
    expect(strongerDocRole('viewer', 'editor')).toBe('editor')
    expect(strongerDocRole('owner', 'editor')).toBe('owner')
    expect(strongerDocRole('viewer', 'viewer')).toBe('viewer')
    expect([docRoleCanEdit('owner'), docRoleCanEdit('editor'), docRoleCanEdit('viewer')]).toEqual([true, true, false])
  })

  it('P-2.4 names a document for the collaboration server and reads the name back', () => {
    const name = collabDocumentName('org_1', DOC_ID)
    expect(name).toBe(`doc:org_1:${DOC_ID}`)
    expect(parseCollabDocumentName(name)).toEqual({ organizationId: 'org_1', docId: DOC_ID })
    expect(parseCollabDocumentName(`doc:org_1:${DOC_ID}:extra`)).toBeNull()
    expect(parseCollabDocumentName(`note:org_1:${DOC_ID}`)).toBeNull()
    expect(parseCollabDocumentName('doc::')).toBeNull()
  })

  it('gives the same person the same cursor colour every time', () => {
    expect(collabColor('user_1')).toBe(collabColor('user_1'))
    expect(COLLAB_COLORS).toContain(collabColor('user_2'))
  })

  it('accepts an empty create request and rejects unknown fields and roles', () => {
    expect(createDocReqSchema.parse({})).toEqual({})
    expect(createDocReqSchema.parse({ title: '  Plan  ', projectId: null })).toEqual({ title: 'Plan', projectId: null })
    expect(createDocReqSchema.safeParse({ ownerId: 'someone' }).success).toBe(false)
    expect(setDocMemberReqSchema.safeParse({ role: 'owner' }).success).toBe(false)
    expect(updateDocReqSchema.safeParse({ workspaceRole: 'owner' }).success).toBe(false)
  })

  it('does not let a file upload pose as a rich-text document', () => {
    expect(assetTypeFromMime(DOC_MIME)).toBeNull()
  })
})

describe('@m1.2 C-2.2 importing files as documents', () => {
  it('tells how to read a file from its name and what to call the document', () => {
    expect(
      ['plan.md', 'Plan.MARKDOWN', 'notes.txt', 'page.html', 'page.htm', ' a.b.md '].map(docImportFormatOf)
    ).toEqual(['markdown', 'markdown', 'text', 'html', 'html', 'markdown'])
    expect(['report.docx', 'photo.png', 'README', 'md', ''].map(docImportFormatOf)).toEqual([
      null,
      null,
      null,
      null,
      null
    ])
    expect(docImportTitleOf('Kyoto plan.md')).toBe('Kyoto plan')
    expect(docImportTitleOf('a.b.txt')).toBe('a.b')
    expect(docImportTitleOf('.md')).toBeUndefined()
    expect(docImportTitleOf(`${'x'.repeat(400)}.md`)).toHaveLength(ASSET_TITLE_MAX_LENGTH)
    expect(DOC_IMPORT_ACCEPT.split(',').map(ending => docImportFormatOf(`file${ending}`))).not.toContain(null)
  })

  it('accepts a file within the limit and nothing the importer cannot read', () => {
    expect(importDocReqSchema.parse({ format: 'text', content: '', title: ' Notes ' })).toEqual({
      format: 'text',
      content: '',
      title: 'Notes'
    })
    expect(importDocReqSchema.safeParse({ format: 'text', content: 'x'.repeat(DOC_IMPORT_MAX_LENGTH) }).success).toBe(
      true
    )
    expect(
      importDocReqSchema.safeParse({ format: 'text', content: 'x'.repeat(DOC_IMPORT_MAX_LENGTH + 1) }).success
    ).toBe(false)
    expect(importDocReqSchema.safeParse({ format: 'docx', content: 'x' }).success).toBe(false)
    expect(importDocReqSchema.safeParse({ format: 'text', content: 'x', ownerId: 'someone' }).success).toBe(false)
  })
})
