import { randomUUID } from 'node:crypto'
import type { JobRow } from './job.store'
import type { JobUpdatedPayload } from '@libs/asset-contract'
import type { EventEnvelopeV1 } from '@libs/platform-contract'

import { Injectable, Logger } from '@nestjs/common'

import { JOB_UPDATED_EVENT, jobTypeSchema } from '@libs/asset-contract'
import { PULSE_ORGANIZATION_EVENTS_CHANNEL } from '@libs/platform-contract'
import { RedisService } from '@libs/server-redis'

/** Tells connected clients that a job changed; pulse delivers it to sockets subscribed to the organization. */
@Injectable()
export class JobEventsPublisher {
  private readonly logger = new Logger(JobEventsPublisher.name)

  constructor(private readonly redis: RedisService) {}

  async updated(job: JobRow, correlationId: string): Promise<void> {
    const type = jobTypeSchema.safeParse(job.type)
    if (!type.success) return
    const envelope: EventEnvelopeV1<JobUpdatedPayload> = {
      id: randomUUID(),
      type: JOB_UPDATED_EVENT,
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId,
      actor: { userId: job.userId, organizationId: job.organizationId },
      payload: {
        jobId: job.id,
        type: type.data,
        status: job.status,
        progress: job.progress,
        assetId: job.assetId,
        error: job.error
      }
    }
    try {
      await this.redis.client.publish(PULSE_ORGANIZATION_EVENTS_CHANNEL, JSON.stringify(envelope))
    } catch (error) {
      // Realtime is best effort: the job row is the truth and clients re-read it on reconnect.
      this.logger.warn(`job.updated for ${job.id} was not published: ${error instanceof Error ? error.message : error}`)
    }
  }
}
