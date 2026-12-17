import {
  assetTypeFromMime,
  COLLAB_COLORS,
  collabColor,
  collabDocumentName,
  createDocReqSchema,
  DOC_MIME,
  docRoleCanEdit,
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
