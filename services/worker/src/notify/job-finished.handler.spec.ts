import type { PushMessage, PushSender } from './push-sender'
import type { PrismaService } from '@libs/pg-dao'
import type { EventEnvelopeV1 } from '@libs/platform-contract'

import { describe, expect, it, vi } from 'vitest'

import { JOB_FINISHED_EVENT } from '@libs/asset-contract'

import { PlatformHandlerRegistry } from '~/app/platform-handler.registry'
import { PermanentJobError } from '~/jobs/job.error'

import { JobFinishedHandler, shouldNotify } from './job-finished.handler'
import { jobFinishedEnvelope } from './job-finished.publisher'
import { pushText } from './push-text'

// The handler only needs the client's shape; the real module opens a database connection on import.
vi.mock('@libs/pg-dao', () => ({ PrismaService: class {} }))
vi.mock('@golevelup/nestjs-rabbitmq', () => ({ AmqpConnection: class {} }))

const now = new Date('2026-12-19T23:00:00.000Z')
const JOB_ID = '11111111-1111-4111-8111-111111111111'
const ASSET_ID = '22222222-2222-4222-8222-222222222222'

interface JobRecord {
  id: string
  organizationId: string
  userId: string
  status: string
  assetId: string | null
  input: unknown
  error: unknown
}
interface AssetRecord {
  id: string
  organizationId: string
  type: string
  source: string
  title: string
}
interface NotificationRecord {
  id: string
  organizationId: string
  userId: string
  kind: string
  jobId: string
  jobType: string
  assetId: string | null
  title: string | null
  errorCode: string | null
  pushedAt: Date | null
}
interface DeviceRecord {
  userId: string
  token: string
  locale: string | null
}

const envelope = (
  payload: unknown,
  organizationId: string | undefined = 'org-1',
  id = 'message-1'
): EventEnvelopeV1<unknown> => ({
  id,
  type: JOB_FINISHED_EVENT,
  version: 1,
  occurredAt: now.toISOString(),
  correlationId: 'correlation-1',
  actor: { userId: 'user-1', organizationId },
  payload
})
const finished = (type: string, status: string) => envelope({ jobId: JOB_ID, type, status })

/** Jobs, assets, notifications and devices in memory, with the conditions the real tables apply. */
function harness(options: {
  job?: Partial<JobRecord> | null
  asset?: Partial<AssetRecord> | null
  devices?: DeviceRecord[]
  enabled?: boolean
  send?: (messages: readonly PushMessage[]) => Promise<{ unregistered: string[] }>
}) {
  const job: JobRecord | null =
    options.job === null
      ? null
      : {
          id: JOB_ID,
          organizationId: 'org-1',
          userId: 'user-1',
          status: 'succeeded',
          assetId: ASSET_ID,
          input: null,
          error: null,
          ...options.job
        }
  const asset: AssetRecord | null =
    options.asset === null
      ? null
      : {
          id: ASSET_ID,
          organizationId: 'org-1',
          type: 'doc',
          source: 'share',
          title: 'A long read',
          ...options.asset
        }
  const notifications: NotificationRecord[] = []
  let devices = [...(options.devices ?? [])]
  const sent: PushMessage[][] = []
  const sender: PushSender = {
    enabled: options.enabled ?? true,
    send: vi.fn(async (messages: readonly PushMessage[]) => {
      sent.push([...messages])
      return options.send ? options.send(messages) : { unregistered: [] }
    })
  }
  const prisma = {
    job: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; organizationId: string } }) =>
        job && job.id === where.id && job.organizationId === where.organizationId ? job : null
      )
    },
    asset: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; organizationId: string } }) =>
        asset && asset.id === where.id && asset.organizationId === where.organizationId ? asset : null
      )
    },
    notification: {
      createMany: vi.fn(async ({ data }: { data: Omit<NotificationRecord, 'pushedAt'>[] }) => {
        for (const row of data) {
          if (notifications.some(held => held.jobId === row.jobId && held.kind === row.kind)) continue
          notifications.push({ ...row, pushedAt: null })
        }
      }),
      findFirst: vi.fn(
        async ({ where }: { where: { jobId: string; kind: string; organizationId: string } }) =>
          notifications.find(
            row => row.jobId === where.jobId && row.kind === where.kind && row.organizationId === where.organizationId
          ) ?? null
      ),
      updateMany: vi.fn(
        async ({ where, data }: { where: { id: string; pushedAt: null }; data: { pushedAt: Date } }) => {
          const row = notifications.find(held => held.id === where.id && held.pushedAt === null)
          if (row) row.pushedAt = data.pushedAt
          return { count: row ? 1 : 0 }
        }
      )
    },
    pushDevice: {
      findMany: vi.fn(async ({ where }: { where: { userId: string } }) =>
        devices.filter(device => device.userId === where.userId)
      ),
      deleteMany: vi.fn(async ({ where }: { where: { userId: string; token: { in: string[] } } }) => {
        devices = devices.filter(device => device.userId !== where.userId || !where.token.in.includes(device.token))
      })
    }
  }
  const registry = new PlatformHandlerRegistry()
  const handler = new JobFinishedHandler(prisma as unknown as PrismaService, sender, registry)
  return { handler, registry, prisma, sender, sent, notifications, devices: () => devices }
}

const phone: DeviceRecord = { userId: 'user-1', token: 'ExponentPushToken[one]', locale: 'en-US' }

describe('JobFinishedHandler @m1.4', () => {
  it('C-3.2 writes one notification and pushes it to each of the owner’s phones in the phone’s language', async () => {
    const h = harness({
      devices: [
        phone,
        { userId: 'user-1', token: 'ExponentPushToken[two]', locale: 'zh-Hans-CN' },
        { userId: 'user-2', token: 'ExponentPushToken[other]', locale: 'en' }
      ]
    })
    await expect(h.handler.handle(finished('ingest.web', 'succeeded'), now)).resolves.toBe('notified')

    expect(h.notifications).toEqual([
      expect.objectContaining({
        organizationId: 'org-1',
        userId: 'user-1',
        kind: 'job.succeeded',
        jobId: JOB_ID,
        jobType: 'ingest.web',
        assetId: ASSET_ID,
        title: 'A long read',
        errorCode: null,
        pushedAt: now
      })
    ])
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]).toEqual([
      {
        to: 'ExponentPushToken[one]',
        title: 'Saved to Postfly',
        body: 'A long read',
        data: expect.objectContaining({ kind: 'job.succeeded', jobId: JOB_ID, assetId: ASSET_ID })
      },
      expect.objectContaining({ to: 'ExponentPushToken[two]', title: '已保存到 Postfly', body: 'A long read' })
    ])
    expect(h.sent[0]?.[0]?.data).toMatchObject({ organizationId: 'org-1', notificationId: h.notifications[0]?.id })
  })

  it('A10 handles a message delivered again only once: one notification, one push', async () => {
    const h = harness({ devices: [phone] })
    await h.handler.handle(finished('ingest.web', 'succeeded'), now)
    await expect(h.handler.handle(finished('ingest.web', 'succeeded'), now)).resolves.toBe('duplicate')
    // The same ending announced under another message id is still the same notification.
    await expect(
      h.handler.handle(envelope({ jobId: JOB_ID, type: 'ingest.web', status: 'succeeded' }, 'org-1', 'message-2'), now)
    ).resolves.toBe('duplicate')
    expect(h.notifications).toHaveLength(1)
    expect(h.sender.send).toHaveBeenCalledTimes(1)
  })

  it('pushes on the next delivery when the push service failed, without a second notification', async () => {
    let calls = 0
    const h = harness({
      devices: [phone],
      send: async () => {
        calls += 1
        if (calls === 1) throw new Error('push service down')
        return { unregistered: [] }
      }
    })
    await expect(h.handler.handle(finished('ingest.web', 'succeeded'), now)).rejects.toThrow('push service down')
    expect(h.notifications).toEqual([expect.objectContaining({ pushedAt: null })])
    await expect(h.handler.handle(finished('ingest.web', 'succeeded'), now)).resolves.toBe('notified')
    expect(h.notifications).toEqual([expect.objectContaining({ pushedAt: now })])
  })

  it('names a failed link by its address and carries the error code', async () => {
    const h = harness({
      job: {
        status: 'failed',
        assetId: null,
        input: { url: 'https://example.com/post' },
        error: { code: 'url_unsupported', message: 'not a page' }
      },
      devices: [phone]
    })
    await expect(h.handler.handle(finished('ingest.url', 'failed'), now)).resolves.toBe('notified')
    expect(h.notifications[0]).toMatchObject({
      kind: 'job.failed',
      assetId: null,
      title: 'https://example.com/post',
      errorCode: 'url_unsupported'
    })
    expect(h.sent[0]?.[0]).toMatchObject({ title: "Couldn't save the link", body: 'https://example.com/post' })
    expect(h.sent[0]?.[0]?.data).not.toHaveProperty('assetId')
  })

  it('writes the notification without pushing when pushes are off or the owner has no phone', async () => {
    const off = harness({ devices: [phone], enabled: false })
    await expect(off.handler.handle(finished('ingest.video', 'succeeded'), now)).resolves.toBe('notified')
    expect(off.sender.send).not.toHaveBeenCalled()
    expect(off.notifications).toHaveLength(1)

    const nobody = harness({ devices: [] })
    await expect(nobody.handler.handle(finished('ingest.video', 'succeeded'), now)).resolves.toBe('notified')
    expect(nobody.sender.send).not.toHaveBeenCalled()
  })

  it('forgets a token the push service no longer knows, and only the owner’s', async () => {
    const h = harness({
      devices: [phone, { userId: 'user-2', token: 'ExponentPushToken[one-b]', locale: null }],
      send: async () => ({ unregistered: ['ExponentPushToken[one]', 'ExponentPushToken[one-b]'] })
    })
    await h.handler.handle(finished('ingest.web', 'succeeded'), now)
    expect(h.devices()).toEqual([{ userId: 'user-2', token: 'ExponentPushToken[one-b]', locale: null }])
  })

  it('never reads a job or an asset of another organization', async () => {
    const h = harness({ devices: [phone] })
    await expect(
      h.handler.handle(envelope({ jobId: JOB_ID, type: 'ingest.web', status: 'succeeded' }, 'org-2'), now)
    ).resolves.toBe('missing')
    expect(h.notifications).toHaveLength(0)
    expect(h.sender.send).not.toHaveBeenCalled()
  })

  it('skips an ending the job has moved on from, and jobs nobody is waiting for', async () => {
    const requeued = harness({ job: { status: 'queued' }, devices: [phone] })
    await expect(requeued.handler.handle(finished('ingest.web', 'failed'), now)).resolves.toBe('superseded')

    const clipped = harness({ asset: { source: 'extension' }, devices: [phone] })
    await expect(clipped.handler.handle(finished('ingest.web', 'succeeded'), now)).resolves.toBe('skipped')
    expect(clipped.notifications).toHaveLength(0)

    const gone = harness({ job: null })
    await expect(gone.handler.handle(finished('ingest.web', 'succeeded'), now)).resolves.toBe('missing')
  })

  it('rejects a message it cannot read and registers for job.finished', async () => {
    const h = harness({})
    await expect(h.handler.handle(envelope({ jobId: 'nope' }), now)).rejects.toBeInstanceOf(PermanentJobError)
    await expect(
      h.handler.handle(envelope(finished('ingest.web', 'succeeded').payload, ''), now)
    ).rejects.toBeInstanceOf(PermanentJobError)
    expect(h.registry.resolve(JOB_FINISHED_EVENT, 1)).toBeTypeOf('function')
  })
})

describe('shouldNotify', () => {
  it('announces a shared link once, where its chain ends', () => {
    // A page goes on to ingest.web; a link to an image ends here.
    expect(shouldNotify({ type: 'ingest.url', status: 'succeeded' }, { type: 'doc', source: 'share' })).toBe(false)
    expect(shouldNotify({ type: 'ingest.url', status: 'succeeded' }, { type: 'image', source: 'share' })).toBe(true)
    expect(shouldNotify({ type: 'ingest.url', status: 'failed' }, null)).toBe(true)
    expect(shouldNotify({ type: 'ingest.web', status: 'succeeded' }, { type: 'doc', source: 'share' })).toBe(true)
    expect(shouldNotify({ type: 'ingest.web', status: 'failed' }, { type: 'doc', source: 'share' })).toBe(true)
    expect(shouldNotify({ type: 'ingest.web', status: 'succeeded' }, { type: 'doc', source: 'extension' })).toBe(false)
    expect(shouldNotify({ type: 'ingest.video', status: 'failed' }, null)).toBe(true)
    expect(shouldNotify({ type: 'media.extract-metadata', status: 'succeeded' }, null)).toBe(false)
  })
})

describe('jobFinishedEnvelope', () => {
  const job = {
    id: JOB_ID,
    userId: 'user-1',
    organizationId: 'org-1',
    type: 'ingest.url',
    status: 'succeeded' as const,
    attempts: 2
  }

  it('gives the same ending the same message id, and another attempt another one', () => {
    const first = jobFinishedEnvelope(job, 'c-1', now)
    expect(first).toMatchObject({
      id: `job.finished:${JOB_ID}:2:succeeded`,
      type: JOB_FINISHED_EVENT,
      actor: { userId: 'user-1', organizationId: 'org-1' },
      payload: { jobId: JOB_ID, type: 'ingest.url', status: 'succeeded' }
    })
    expect(jobFinishedEnvelope(job, 'c-2', now)?.id).toBe(first?.id)
    expect(jobFinishedEnvelope({ ...job, attempts: 3 }, 'c-1', now)?.id).not.toBe(first?.id)
  })

  it('announces nothing for jobs that are not over or that nobody is told about', () => {
    expect(jobFinishedEnvelope({ ...job, status: 'queued' }, 'c-1', now)).toBeNull()
    expect(jobFinishedEnvelope({ ...job, type: 'media.extract-metadata' }, 'c-1', now)).toBeNull()
    expect(jobFinishedEnvelope({ ...job, type: 'media.unknown' }, 'c-1', now)).toBeNull()
  })
})

describe('pushText', () => {
  it('names the thing when it has a name and says where to look when it has none', () => {
    expect(pushText('en', 'job.succeeded', 'ingest.web', 'A long read')).toEqual({
      title: 'Saved to Postfly',
      body: 'A long read'
    })
    expect(pushText('en', 'job.failed', 'ingest.video', null)).toEqual({
      title: "Couldn't save the video",
      body: 'Open Activity to see what went wrong.'
    })
    expect(pushText('zh', 'job.failed', 'ingest.url', '  ')).toEqual({
      title: '链接保存失败',
      body: '打开 Activity 查看原因。'
    })
    expect(pushText('en', 'job.succeeded', 'ingest.video', 'x'.repeat(300)).body).toHaveLength(120)
  })
})
