import { randomUUID } from 'node:crypto'
import type { JobRow } from './job.store'
import type { JobDispatchPayload, JobType } from '@libs/asset-contract'
import type { EventEnvelopeV1 } from '@libs/platform-contract'

import { Injectable, Logger } from '@nestjs/common'

import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'

import { JOB_DISPATCH_EVENT, jobQueueName, jobQueueOf } from '@libs/asset-contract'
import { PrismaService } from '@libs/pg-dao'
import { PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'

export interface JobDispatchMessage {
  routingKey: string
  envelope: EventEnvelopeV1<JobDispatchPayload>
  options: { persistent: true; contentType: string; messageId: string; correlationId: string }
}

/**
 * The message that tells a queue group to run a job. Its id is the job's id, so however many times
 * it is sent, the inbox lets it through once.
 */
export function jobDispatchMessage(
  job: Pick<JobRow, 'id' | 'userId' | 'organizationId'>,
  type: JobType,
  now: Date
): JobDispatchMessage {
  const envelope: EventEnvelopeV1<JobDispatchPayload> = {
    id: job.id,
    type: JOB_DISPATCH_EVENT,
    version: 1,
    occurredAt: now.toISOString(),
    correlationId: randomUUID(),
    actor: { userId: job.userId, organizationId: job.organizationId },
    payload: { jobId: job.id }
  }
  return {
    routingKey: jobQueueName(jobQueueOf(type)),
    envelope,
    options: {
      persistent: true,
      contentType: 'application/json',
      messageId: envelope.id,
      correlationId: envelope.correlationId
    }
  }
}

/** Lets one job start another, for work that should not hold up the first (a preview after ingest). */
@Injectable()
export class JobDispatcher {
  private readonly logger = new Logger(JobDispatcher.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly amqp: AmqpConnection
  ) {}

  /**
   * Queues a follow-up job for an asset unless it already has one of that type, so a retried parent
   * does not start the work twice. Returns the job's id.
   */
  async followUp(parent: Pick<JobRow, 'organizationId' | 'userId'>, assetId: string, type: JobType): Promise<string> {
    const existing = await this.prisma.job.findFirst({
      where: { organizationId: parent.organizationId, assetId, type },
      select: { id: true }
    })
    if (existing) return existing.id

    const job = await this.prisma.job.create({
      data: { id: randomUUID(), organizationId: parent.organizationId, userId: parent.userId, assetId, type },
      select: { id: true, organizationId: true, userId: true }
    })
    const message = jobDispatchMessage(job, type, new Date())
    try {
      await this.amqp.publish(PLATFORM_EVENT_EXCHANGE, message.routingKey, message.envelope, message.options)
    } catch (error) {
      // The row is queued; the scheduler's sweep delivers it within a minute or so.
      this.logger.warn(`Job ${job.id} was queued but not announced: ${error instanceof Error ? error.message : error}`)
    }
    return job.id
  }
}
