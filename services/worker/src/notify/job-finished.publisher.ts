import type { JobFinishedPayload } from '@libs/asset-contract'
import type { EventEnvelopeV1 } from '@libs/platform-contract'
import type { JobRow } from '~/jobs/job.store'

import { Injectable, Logger } from '@nestjs/common'

import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'

import { JOB_FINISHED_EVENT, jobFinishedStatusSchema, jobTypeSchema, NOTIFY_JOB_TYPES } from '@libs/asset-contract'
import { PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'

/**
 * The message for one ending of one job. Its id names the job, the attempt and the outcome, so
 * however many times it is sent the inbox lets it through once, while a job that failed, was
 * queued again and then succeeded announces both endings.
 */
export function jobFinishedEnvelope(
  job: Pick<JobRow, 'id' | 'userId' | 'organizationId' | 'type' | 'status' | 'attempts'>,
  correlationId: string,
  now: Date
): EventEnvelopeV1<JobFinishedPayload> | null {
  const type = jobTypeSchema.safeParse(job.type)
  const status = jobFinishedStatusSchema.safeParse(job.status)
  if (!type.success || !status.success || !NOTIFY_JOB_TYPES.includes(type.data)) return null
  return {
    id: `${JOB_FINISHED_EVENT}:${job.id}:${job.attempts}:${status.data}`,
    type: JOB_FINISHED_EVENT,
    version: 1,
    occurredAt: now.toISOString(),
    correlationId,
    actor: { userId: job.userId, organizationId: job.organizationId },
    payload: { jobId: job.id, type: type.data, status: status.data }
  }
}

/** Announces that a job ended for good, for the notify queue to decide whether its owner is told. */
@Injectable()
export class JobFinishedPublisher {
  private readonly logger = new Logger(JobFinishedPublisher.name)

  constructor(private readonly amqp: AmqpConnection) {}

  async finished(job: JobRow, correlationId: string): Promise<void> {
    const envelope = jobFinishedEnvelope(job, correlationId, new Date())
    if (!envelope) return
    try {
      await this.amqp.publish(PLATFORM_EVENT_EXCHANGE, JOB_FINISHED_EVENT, envelope, {
        persistent: true,
        contentType: 'application/json',
        messageId: envelope.id,
        correlationId
      })
    } catch (error) {
      // The job itself is done and Activity shows it; only the notification is lost.
      this.logger.warn(
        `job.finished for ${job.id} was not announced: ${error instanceof Error ? error.message : error}`
      )
    }
  }
}
