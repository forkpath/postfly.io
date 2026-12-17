import type { WorkspaceClient } from '../workspace'

import { describe, expect, it, vi } from 'vitest'

import { rejectUpload } from '../upload-scheduler'
import { resolveWorkspace, workspaceSlug } from '../workspace'

function client(organizations: string[], active: string | null) {
  return {
    listOrganizations: vi.fn().mockResolvedValue(organizations.map(id => ({ id }))),
    activeOrganizationId: vi.fn().mockResolvedValue(active),
    setActive: vi.fn().mockResolvedValue(undefined),
    create: vi.fn().mockResolvedValue({ id: 'created' })
  } satisfies WorkspaceClient
}

describe('resolveWorkspace', () => {
  it('keeps the active organization when the user still belongs to it', async () => {
    const auth = client(['a', 'b'], 'b')
    await expect(resolveWorkspace(auth, { name: 'Mina' })).resolves.toEqual({ organizationId: 'b', created: false })
    expect(auth.setActive).not.toHaveBeenCalled()
    expect(auth.create).not.toHaveBeenCalled()
  })

  it('falls back to the first organization when none is active or the active one is gone', async () => {
    for (const active of [null, 'left-this-one']) {
      const auth = client(['a', 'b'], active)
      await expect(resolveWorkspace(auth, { name: 'Mina' })).resolves.toEqual({ organizationId: 'a', created: false })
      expect(auth.setActive).toHaveBeenCalledWith('a')
      expect(auth.create).not.toHaveBeenCalled()
    }
  })

  it('creates and activates a personal workspace for a user without any organization', async () => {
    const auth = client([], null)
    await expect(resolveWorkspace(auth, { name: "Mina's workspace", slug: 'ws-test' })).resolves.toEqual({
      organizationId: 'created',
      created: true
    })
    expect(auth.create).toHaveBeenCalledWith({ name: "Mina's workspace", slug: 'ws-test' })
    expect(auth.setActive).toHaveBeenCalledWith('created')
  })

  it('generates url-safe slugs', () => {
    expect(workspaceSlug(() => '0f8fad5b-d9cb-469f-a165-70867728950e')).toBe('ws-0f8fad5bd9cb')
  })
})

describe('rejectUpload', () => {
  it('rejects unsupported types and empty or oversized files before any request is made', () => {
    expect(rejectUpload({ mime: 'image/png', size: 10 })).toBeNull()
    expect(rejectUpload({ mime: 'application/zip', size: 10 })).toBe('unsupported')
    expect(rejectUpload({ mime: '', size: 10 })).toBe('unsupported')
    expect(rejectUpload({ mime: 'video/mp4', size: 0 })).toBe('tooLarge')
    expect(rejectUpload({ mime: 'video/mp4', size: 6 * 1024 ** 3 })).toBe('tooLarge')
  })
})
