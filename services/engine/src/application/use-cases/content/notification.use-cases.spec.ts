import type { ContentScope } from './content-access'
import type { NotificationView, PushDeviceRecord } from '~/domain/content/content.ports'

import { describe, expect, it, vi } from 'vitest'

import { ContentError } from '~/domain/content/content.error'

import { NotificationUseCases } from './notification.use-cases'

const now = new Date('2026-12-19T23:00:00.000Z')
const scope: ContentScope = { userId: 'user-1', organizationId: 'org-1' }

interface Row extends NotificationView {
  organizationId: string
  userId: string
}

const row = (id: string, owner: Partial<Pick<Row, 'organizationId' | 'userId'>> = {}): Row => ({
  id,
  organizationId: 'org-1',
  userId: 'user-1',
  kind: 'job.succeeded',
  jobId: `job-${id}`,
  jobType: 'ingest.url',
  assetId: null,
  title: 'A long read',
  errorCode: null,
  readAt: null,
  createdAt: now,
  ...owner
})

/** In-memory rows with the repository's rule: every call is narrowed to one organization and one person. */
function harness(rows: Row[] = [], member = true) {
  const devices: PushDeviceRecord[] = []
  const mine = (organizationId: string, userId: string) =>
    rows.filter(held => held.organizationId === organizationId && held.userId === userId)
  const notifications = {
    list: vi.fn(async (organizationId: string, userId: string) => ({
      items: mine(organizationId, userId),
      nextCursor: null
    })),
    unread: vi.fn(
      async (organizationId: string, userId: string) =>
        mine(organizationId, userId).filter(held => held.readAt === null).length
    ),
    markRead: vi.fn(async (organizationId: string, userId: string, ids: readonly string[] | undefined, at: Date) => {
      for (const held of mine(organizationId, userId)) {
        if (held.readAt === null && (!ids || ids.includes(held.id))) held.readAt = at
      }
    })
  }
  const store = {
    save: vi.fn(async (device: PushDeviceRecord) => {
      const index = devices.findIndex(held => held.token === device.token)
      if (index >= 0) devices[index] = device
      else devices.push(device)
    }),
    remove: vi.fn(async (userId: string, token: string) => {
      const index = devices.findIndex(held => held.token === token && held.userId === userId)
      if (index < 0) return false
      devices.splice(index, 1)
      return true
    })
  }
  const access = {
    authorize: vi.fn(async () => {
      if (!member) throw new ContentError('forbidden')
    })
  }
  return { useCases: new NotificationUseCases(notifications, store, access, () => now), rows, devices, notifications }
}

describe('NotificationUseCases @m1.4', () => {
  it('lists a person’s own notifications with the unread count', async () => {
    const h = harness([row('a'), row('b'), row('c', { userId: 'user-2' }), row('d', { organizationId: 'org-2' })])
    const page = await h.useCases.list(scope, { limit: 50 })
    expect(page.items.map(item => item.id)).toEqual(['a', 'b'])
    expect(page.unread).toBe(2)
  })

  it('marks the named notifications read, or all of them, and never another person’s', async () => {
    const h = harness([row('a'), row('b'), row('c', { userId: 'user-2' }), row('d', { organizationId: 'org-2' })])
    await expect(h.useCases.markRead(scope, ['a', 'c', 'd'])).resolves.toEqual({ unread: 1 })
    await expect(h.useCases.markRead(scope, undefined)).resolves.toEqual({ unread: 0 })
    expect(h.rows.map(held => held.readAt)).toEqual([now, now, null, null])
  })

  it('refuses someone who is not a member before reading anything', async () => {
    const h = harness([row('a')], false)
    await expect(h.useCases.list(scope, { limit: 50 })).rejects.toMatchObject({ code: 'forbidden' })
    await expect(h.useCases.markRead(scope, undefined)).rejects.toMatchObject({ code: 'forbidden' })
    expect(h.notifications.list).not.toHaveBeenCalled()
    expect(h.notifications.markRead).not.toHaveBeenCalled()
  })

  it('keeps one row per phone, owned by whoever registered it last, and removes only the owner’s', async () => {
    const h = harness()
    const token = 'ExponentPushToken[one]'
    await h.useCases.registerDevice('user-1', { token, platform: 'ios', locale: 'zh-Hans-CN' })
    await h.useCases.registerDevice('user-1', { token, platform: 'ios' })
    expect(h.devices).toEqual([{ userId: 'user-1', token, platform: 'ios', locale: null }])

    await expect(h.useCases.removeDevice('user-2', token)).resolves.toEqual({ registered: false })
    expect(h.devices).toHaveLength(1)
    await h.useCases.registerDevice('user-2', { token, platform: 'ios' })
    expect(h.devices).toEqual([{ userId: 'user-2', token, platform: 'ios', locale: null }])
    await h.useCases.removeDevice('user-2', token)
    expect(h.devices).toHaveLength(0)
  })
})
