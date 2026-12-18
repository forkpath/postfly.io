import type { ContentScope } from './content-access'
import type { AssetSnapshot } from '~/domain/content/asset.entity'
import type { DocMemberProfile, DocVersionRecord } from '~/domain/content/content.ports'
import type { DocSnapshot } from '~/domain/content/doc.entity'

import { describe, expect, it, vi } from 'vitest'

import { DOC_MAX_MEMBERS, DOC_MIME } from '@libs/asset-contract'

import { ContentError } from '~/domain/content/content.error'

import { DocUseCases } from './doc.use-cases'

const now = new Date('2027-01-20T08:00:00.000Z')
const owner: ContentScope = { userId: 'user-owner', organizationId: 'org-1' }
const colleague: ContentScope = { userId: 'user-colleague', organizationId: 'org-1' }
const outsider: ContentScope = { userId: 'user-outsider', organizationId: 'org-1' }
const elsewhere: ContentScope = { userId: 'user-owner', organizationId: 'org-2' }

async function reason(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    if (error instanceof ContentError) return `${error.code}:${error.reason}`
    throw error
  }
  throw new Error('Expected a ContentError')
}

/** In-memory documents that, like the database, only answer inside the organization asked for. */
function harness() {
  let counter = 0
  const rows = new Map<string, { asset: AssetSnapshot; doc: DocSnapshot }>()
  const people: Record<string, string[]> = {
    'org-1': ['user-owner', 'user-colleague'],
    'org-2': ['user-owner']
  }
  const state: { references: boolean; versions: DocVersionRecord[] } = { references: true, versions: [] }
  const docs = {
    create: vi.fn(async (asset: AssetSnapshot, doc: DocSnapshot) => {
      rows.set(doc.id, { asset, doc })
    }),
    find: vi.fn(async (organizationId: string, id: string) => {
      const row = rows.get(id)
      return row && row.doc.organizationId === organizationId ? row : null
    }),
    saveAccess: vi.fn(async (doc: DocSnapshot) => {
      const row = rows.get(doc.id)
      if (!row) return false
      rows.set(doc.id, { ...row, doc })
      return true
    }),
    profiles: vi.fn(
      async (organizationId: string, userIds: string[]): Promise<DocMemberProfile[]> =>
        userIds
          .filter(userId => people[organizationId]?.includes(userId))
          .map(userId => ({ userId, name: userId.replace('user-', ''), email: `${userId}@example.test`, image: null }))
    )
  }
  const access = {
    authorize: vi.fn(async (scope: ContentScope) => {
      if (!people[scope.organizationId]?.includes(scope.userId)) throw new ContentError('forbidden')
    })
  }
  const tokens = {
    issue: vi.fn((claims: { docId: string; userId: string; role: string }, at: Date) => ({
      token: `token:${claims.docId}:${claims.userId}:${claims.role}`,
      expiresAt: new Date(at.getTime() + 300_000)
    }))
  }
  const assets = { ownsReferences: vi.fn(async () => state.references) }
  const text = { listVersions: vi.fn(async (): Promise<DocVersionRecord[]> => state.versions) }
  const useCases = new DocUseCases(
    docs,
    assets,
    access,
    tokens,
    text,
    () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    () => now
  )
  return { useCases, docs, tokens, text, rows, people, state }
}

describe('@m1.2 DocUseCases', () => {
  it('P-2.4 creates an untitled document that is ready, takes no storage and belongs to its creator', async () => {
    const { useCases } = harness()
    const view = await useCases.create(owner, {})
    expect(view.asset).toMatchObject({
      type: 'doc',
      title: 'Untitled',
      mime: DOC_MIME,
      status: 'ready',
      sizeBytes: 0,
      userId: 'user-owner',
      organizationId: 'org-1'
    })
    expect(view.doc).toMatchObject({ id: view.asset.id, workspaceRole: 'editor', wordCount: 0 })
    expect(view.role).toBe('owner')
    expect(view.members).toEqual([
      { userId: 'user-owner', name: 'owner', email: 'user-owner@example.test', image: null, role: 'owner' }
    ])
  })

  it('refuses a project or tag from somewhere else', async () => {
    const { useCases, state, docs } = harness()
    state.references = false
    expect(await reason(() => useCases.create(owner, { title: 'Plan', tagIds: ['t'] }))).toBe(
      'invalid:unknown_project_or_tag'
    )
    expect(docs.create).not.toHaveBeenCalled()
  })

  it('P-2.4 gives colleagues the workspace role, and the stronger one when they are added by name', async () => {
    const { useCases } = harness()
    const { asset } = await useCases.create(owner, { title: 'Plan' })
    expect((await useCases.get(colleague, asset.id)).role).toBe('editor')

    await useCases.shareWithWorkspace(owner, asset.id, 'viewer')
    expect((await useCases.get(colleague, asset.id)).role).toBe('viewer')

    const shared = await useCases.setMember(owner, asset.id, 'user-colleague', 'editor')
    expect(shared.members.map(member => `${member.userId}:${member.role}`)).toEqual([
      'user-owner:owner',
      'user-colleague:editor'
    ])
    expect((await useCases.get(colleague, asset.id)).role).toBe('editor')

    await useCases.removeMember(owner, asset.id, 'user-colleague')
    expect((await useCases.get(colleague, asset.id)).role).toBe('viewer')
  })

  it('P-2.4 lets only the owner change who has access, and never the owner role itself', async () => {
    const { useCases } = harness()
    const { asset } = await useCases.create(owner, {})
    expect(await reason(() => useCases.shareWithWorkspace(colleague, asset.id, 'viewer'))).toBe('forbidden:owner_only')
    expect(await reason(() => useCases.setMember(colleague, asset.id, 'user-colleague', 'editor'))).toBe(
      'forbidden:owner_only'
    )
    expect(await reason(() => useCases.removeMember(colleague, asset.id, 'user-owner'))).toBe('forbidden:owner_only')
    expect(await reason(() => useCases.setMember(owner, asset.id, 'user-owner', 'viewer'))).toBe(
      'conflict:owner_role_fixed'
    )
    expect(await reason(() => useCases.removeMember(owner, asset.id, 'user-owner'))).toBe('conflict:owner_role_fixed')
    expect(await reason(() => useCases.removeMember(owner, asset.id, 'user-colleague'))).toBe('not_found:not_found')
  })

  it('only adds people who are in the organization, up to the limit', async () => {
    const { useCases, people, docs } = harness()
    const { asset } = await useCases.create(owner, {})
    expect(await reason(() => useCases.setMember(owner, asset.id, 'user-outsider', 'viewer'))).toBe(
      'invalid:not_an_organization_member'
    )
    expect(docs.saveAccess).not.toHaveBeenCalled()

    for (let index = 1; index < DOC_MAX_MEMBERS; index += 1) {
      people['org-1']?.push(`user-${index}`)
      await useCases.setMember(owner, asset.id, `user-${index}`, 'viewer')
    }
    expect(await reason(() => useCases.setMember(owner, asset.id, 'user-colleague', 'viewer'))).toBe(
      'conflict:doc_member_limit'
    )
  })

  it('P-2.4 issues a collaboration token that carries the current role', async () => {
    const { useCases, tokens } = harness()
    const { asset } = await useCases.create(owner, {})
    await useCases.shareWithWorkspace(owner, asset.id, 'viewer')

    const forOwner = await useCases.issueCollabToken(owner, asset.id)
    expect(forOwner).toMatchObject({
      token: `token:${asset.id}:user-owner:owner`,
      documentName: `doc:org-1:${asset.id}`,
      role: 'owner',
      user: { id: 'user-owner', name: 'owner', image: null }
    })
    expect(forOwner.user.color).toMatch(/^#[0-9A-F]{6}$/i)
    expect(forOwner.expiresAt.getTime() - now.getTime()).toBe(300_000)

    expect((await useCases.issueCollabToken(colleague, asset.id)).role).toBe('viewer')
    expect(tokens.issue).toHaveBeenLastCalledWith(
      { docId: asset.id, organizationId: 'org-1', userId: 'user-colleague', role: 'viewer' },
      now
    )
  })

  it('P-2.4 keeps other organizations and non-members out of every call', async () => {
    const { useCases, tokens } = harness()
    const { asset } = await useCases.create(owner, {})
    // 同一个人在另一个组织里：找不到这篇文档。
    expect(await reason(() => useCases.get(elsewhere, asset.id))).toBe('not_found:not_found')
    expect(await reason(() => useCases.issueCollabToken(elsewhere, asset.id))).toBe('not_found:not_found')
    expect(await reason(() => useCases.shareWithWorkspace(elsewhere, asset.id, 'viewer'))).toBe('not_found:not_found')
    // 不在组织里的人：一律拒绝。
    expect(await reason(() => useCases.get(outsider, asset.id))).toBe('forbidden:forbidden')
    expect(await reason(() => useCases.create(outsider, {}))).toBe('forbidden:forbidden')
    expect(await reason(() => useCases.issueCollabToken(outsider, asset.id))).toBe('forbidden:forbidden')
    expect(tokens.issue).not.toHaveBeenCalled()
  })

  it('P-2.4 M1.2-A5 lists saved versions with who saved them, for everyone who can open the document', async () => {
    const { useCases, state, text } = harness()
    const { asset } = await useCases.create(owner, {})
    await useCases.shareWithWorkspace(owner, asset.id, 'viewer')
    state.versions = [
      { id: 'v-3', kind: 'rollback', label: null, authorId: 'user-colleague', wordCount: 12, createdAt: now },
      { id: 'v-2', kind: 'auto', label: null, authorId: null, wordCount: 9, createdAt: now },
      { id: 'v-1', kind: 'manual', label: 'First draft', authorId: 'user-gone', wordCount: 4, createdAt: now }
    ]
    // 只读成员也能看历史。
    const versions = await useCases.listVersions(colleague, asset.id)
    expect(text.listVersions).toHaveBeenCalledWith('org-1', asset.id, 100)
    expect(versions).toEqual([
      {
        id: 'v-3',
        kind: 'rollback',
        label: null,
        wordCount: 12,
        createdAt: now,
        author: { id: 'user-colleague', name: 'colleague', image: null }
      },
      { id: 'v-2', kind: 'auto', label: null, wordCount: 9, createdAt: now, author: null },
      // 保存的人已经离开组织：不再显示是谁。
      { id: 'v-1', kind: 'manual', label: 'First draft', wordCount: 4, createdAt: now, author: null }
    ])
  })

  it('P-2.4 M1.2-A11 keeps the version list inside the organization', async () => {
    const { useCases, text } = harness()
    const { asset } = await useCases.create(owner, {})
    expect(await reason(() => useCases.listVersions(elsewhere, asset.id))).toBe('not_found:not_found')
    expect(await reason(() => useCases.listVersions(outsider, asset.id))).toBe('forbidden:forbidden')
    expect(text.listVersions).not.toHaveBeenCalled()
  })

  it('does not open a document that sits in the trash', async () => {
    const { useCases, rows } = harness()
    const { asset } = await useCases.create(owner, {})
    const row = rows.get(asset.id)
    if (row) rows.set(asset.id, { ...row, asset: { ...row.asset, deletedAt: now } })
    expect(await reason(() => useCases.issueCollabToken(owner, asset.id))).toBe('conflict:asset_in_trash')
  })

  it('stops showing members who have left the organization', async () => {
    const { useCases, people } = harness()
    const { asset } = await useCases.create(owner, {})
    await useCases.setMember(owner, asset.id, 'user-colleague', 'editor')
    people['org-1'] = ['user-owner']
    expect((await useCases.get(owner, asset.id)).members.map(member => member.userId)).toEqual(['user-owner'])
  })
})
