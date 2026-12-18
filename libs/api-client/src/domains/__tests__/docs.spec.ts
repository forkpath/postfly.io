import type { ApiClient } from '../../lib/client'

import { describe, expect, it, vi } from 'vitest'

import { docKeys, docMutations, docQueries, docRequests } from '../docs'

const organizationId = 'org-1'
const docId = '44444444-4444-4444-8444-444444444444'
const now = '2027-01-20T08:00:00.000Z'

const doc = {
  id: docId,
  title: 'Launch plan',
  projectId: null,
  workspaceRole: 'editor',
  role: 'owner',
  wordCount: 0,
  contentUpdatedAt: null,
  deletedAt: null,
  members: [{ userId: 'user-1', name: 'Mia', email: 'mia@example.test', image: null, role: 'owner' }],
  createdAt: now,
  updatedAt: now
}
const token = {
  token: 'v1.payload.signature',
  expiresAt: now,
  documentName: `doc:org-1:${docId}`,
  role: 'owner',
  user: { id: 'user-1', name: 'Mia', image: null, color: '#5B7F3A' }
}

function apiClient() {
  const get = vi.fn().mockResolvedValue(doc)
  const post = vi.fn().mockResolvedValue(doc)
  const patch = vi.fn().mockResolvedValue(doc)
  const put = vi.fn().mockResolvedValue(doc)
  const del = vi.fn().mockResolvedValue(doc)
  return { api: { get, post, patch, put, delete: del } as unknown as ApiClient, get, post, patch, put, del }
}

describe('@m1.2 docs api', () => {
  it('keeps a document under its organization in the cache', () => {
    expect(docKeys.doc('org-1', docId)).toEqual(['content', 'org-1', 'docs', 'detail', docId])
    expect(docKeys.doc('org-1', docId)).not.toEqual(docKeys.doc('org-2', docId))
  })

  it('P-2.4 creates and reads a document and validates what comes back', async () => {
    const { api, get, post } = apiClient()
    await docMutations.create.fn(api, { title: ' Launch plan ' }, { organizationId })
    expect(post).toHaveBeenCalledWith('/organizations/org-1/docs', { title: 'Launch plan' })

    const query = docQueries.doc(api, { organizationId, id: docId })
    expect(await query.queryFn({ queryKey: query.queryKey, signal: AbortSignal.abort() })).toEqual(doc)
    expect(get).toHaveBeenCalledWith(`/organizations/org-1/docs/${docId}`)

    get.mockResolvedValue({ ...doc, role: 'admin' })
    await expect(docRequests.get(api, { organizationId, id: docId })).rejects.toThrow()
  })

  it('P-2.4 changes who has access through the document routes', async () => {
    const { api, patch, put, del } = apiClient()
    await docMutations.share.fn(api, { id: docId, workspaceRole: 'viewer' }, { organizationId })
    expect(patch).toHaveBeenCalledWith(`/organizations/org-1/docs/${docId}`, { workspaceRole: 'viewer' })

    await docMutations.setMember.fn(api, { id: docId, userId: 'user 2', role: 'editor' }, { organizationId })
    expect(put).toHaveBeenCalledWith(`/organizations/org-1/docs/${docId}/members/user%202`, { role: 'editor' })
    await expect(
      docMutations.setMember.fn(api, { id: docId, userId: 'user-2', role: 'owner' as never }, { organizationId })
    ).rejects.toThrow()
    expect(put).toHaveBeenCalledTimes(1)

    await docMutations.removeMember.fn(api, { id: docId, userId: 'user-2' }, { organizationId })
    expect(del).toHaveBeenCalledWith(`/organizations/org-1/docs/${docId}/members/user-2`)
  })

  it('P-2.4 asks for a fresh collaboration token each time', async () => {
    const { api, post } = apiClient()
    post.mockResolvedValue(token)
    expect(await docRequests.collabToken(api, { organizationId, id: docId })).toEqual(token)
    expect(post).toHaveBeenCalledWith(`/organizations/org-1/docs/${docId}/collab-token`)
    post.mockResolvedValue({ ...token, token: '' })
    await expect(docRequests.collabToken(api, { organizationId, id: docId })).rejects.toThrow()
  })

  it('P-2.4 M1.2-A5 reads the saved versions of a document and validates them', async () => {
    const { api, get } = apiClient()
    const versions = {
      items: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          kind: 'manual',
          label: 'First draft',
          author: { id: 'user-1', name: 'Mia', image: null },
          wordCount: 12,
          createdAt: now
        }
      ]
    }
    get.mockResolvedValue(versions)
    const query = docQueries.versions(api, { organizationId, id: docId })
    expect(query.queryKey).toEqual(docKeys.versions('org-1', docId))
    expect(query.queryKey).not.toEqual(docKeys.doc('org-1', docId))
    expect(await query.queryFn({ queryKey: query.queryKey, signal: AbortSignal.abort() })).toEqual(versions)
    expect(get).toHaveBeenCalledWith(`/organizations/org-1/docs/${docId}/versions`)

    get.mockResolvedValue({ items: [{ ...versions.items[0], kind: 'draft' }] })
    await expect(docRequests.versions(api, { organizationId, id: docId })).rejects.toThrow()
  })
})
