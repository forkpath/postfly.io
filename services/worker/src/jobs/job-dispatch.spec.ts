import type { AmqpConnection } from '@golevelup/nestjs-rabbitmq'
import type { PrismaService } from '@libs/pg-dao'

import { describe, expect, it, vi } from 'vitest'

import { JobDispatcher, jobDispatchMessage } from './job-dispatch'

vi.mock('@libs/pg-dao', () => ({ PrismaService: class {} }))

const ORG = 'org-1'
const ASSET = '00000000-0000-4000-8000-000000000001'
const parent = { organizationId: ORG, userId: 'user-1' }

function harness() {
  const state = { existing: null as { id: string } | null }
  const prisma = {
    job: {
      findFirst: vi.fn(async () => state.existing),
      create: vi.fn(async ({ data }: { data: { id: string } }) => ({
        id: data.id,
        organizationId: ORG,
        userId: 'user-1'
      }))
    }
  }
  const amqp = { publish: vi.fn(async () => true) }
  const dispatcher = new JobDispatcher(prisma as unknown as PrismaService, amqp as unknown as AmqpConnection)
  return { state, prisma, amqp, dispatcher }
}

describe('@m1.1 JobDispatcher', () => {
  it('writes the job first, then tells its queue group, under the job id so a repeat is ignored', async () => {
    const h = harness()
    const id = await h.dispatcher.followUp(parent, ASSET, 'media.make-preview')

    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(h.prisma.job.findFirst).toHaveBeenCalledWith({
      where: { organizationId: ORG, assetId: ASSET, type: 'media.make-preview' },
      select: { id: true }
    })
    expect(h.prisma.job.create).toHaveBeenCalledWith({
      data: { id, organizationId: ORG, userId: 'user-1', assetId: ASSET, type: 'media.make-preview' },
      select: { id: true, organizationId: true, userId: true }
    })
    const [exchange, routingKey, envelope, options] = h.amqp.publish.mock.calls[0] as unknown as [
      string,
      string,
      Record<string, unknown>,
      Record<string, unknown>
    ]
    expect([exchange, routingKey]).toEqual(['platform.events.v1', 'jobs.media'])
    expect(envelope).toMatchObject({
      id,
      type: 'job.dispatch',
      version: 1,
      actor: { userId: 'user-1', organizationId: ORG },
      payload: { jobId: id }
    })
    expect(options).toMatchObject({ persistent: true, messageId: id })
    expect(h.prisma.job.create.mock.invocationCallOrder[0]).toBeLessThan(
      h.amqp.publish.mock.invocationCallOrder[0] ?? 0
    )
  })

  it('does not start the same follow-up twice when the parent job runs again', async () => {
    const h = harness()
    h.state.existing = { id: 'job-1' }
    expect(await h.dispatcher.followUp(parent, ASSET, 'media.make-preview')).toBe('job-1')
    expect(h.prisma.job.create).not.toHaveBeenCalled()
    expect(h.amqp.publish).not.toHaveBeenCalled()
  })

  it('keeps the queued job when the broker is away; the sweep delivers it later', async () => {
    const h = harness()
    h.amqp.publish.mockRejectedValueOnce(new Error('broker closed'))
    await expect(h.dispatcher.followUp(parent, ASSET, 'media.make-preview')).resolves.toMatch(/^[0-9a-f-]{36}$/)
    expect(h.prisma.job.create).toHaveBeenCalledTimes(1)
  })

  it('addresses each job type to its own queue group', () => {
    const now = new Date('2026-12-18T00:00:00.000Z')
    const message = jobDispatchMessage({ id: 'job-9', ...parent }, 'media.extract-metadata', now)
    expect(message.routingKey).toBe('jobs.media')
    expect(message.envelope.occurredAt).toBe('2026-12-18T00:00:00.000Z')
    expect(message.options.correlationId).toBe(message.envelope.correlationId)
  })
})
