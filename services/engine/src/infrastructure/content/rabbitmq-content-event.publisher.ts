import { randomUUID } from 'node:crypto'
import type { AssetCreatedPayload, DocChangedPayload, JobDispatchPayload, JobType } from '@libs/asset-contract'
import type { EventEnvelopeV1 } from '@libs/platform-contract'
import type { ContentEventContext, ContentEventPublisher } from '~/domain/content/content.ports'

import { Inject, Injectable } from '@nestjs/common'

import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'

import {
  ASSET_CREATED_EVENT,
  DOC_CHANGED_EVENT,
  JOB_DISPATCH_EVENT,
  jobQueueName,
  jobQueueOf
} from '@libs/asset-contract'
import { PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'

@Injectable()
export class RabbitmqContentEventPublisher implements ContentEventPublisher {
  constructor(@Inject(AmqpConnection) private readonly amqp: AmqpConnection) {}

  async assetCreated(context: ContentEventContext, payload: AssetCreatedPayload): Promise<void> {
    const envelope: EventEnvelopeV1<AssetCreatedPayload> = {
      // One message per job, so a re-dispatch of the same job is recognised by the worker inbox.
      id: payload.jobId,
      type: ASSET_CREATED_EVENT,
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId: context.correlationId || randomUUID(),
      actor: { userId: context.userId, organizationId: context.organizationId },
      payload
    }
    await this.amqp.publish(PLATFORM_EVENT_EXCHANGE, ASSET_CREATED_EVENT, envelope, {
      persistent: true,
      contentType: 'application/json',
      messageId: envelope.id,
      correlationId: envelope.correlationId
    })
  }

  async jobQueued(context: ContentEventContext, job: { id: string; type: JobType }): Promise<void> {
    const envelope: EventEnvelopeV1<JobDispatchPayload> = {
      id: job.id,
      type: JOB_DISPATCH_EVENT,
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId: context.correlationId || randomUUID(),
      actor: { userId: context.userId, organizationId: context.organizationId },
      payload: { jobId: job.id }
    }
    await this.amqp.publish(PLATFORM_EVENT_EXCHANGE, jobQueueName(jobQueueOf(job.type)), envelope, {
      persistent: true,
      contentType: 'application/json',
      messageId: envelope.id,
      correlationId: envelope.correlationId
    })
  }

  async docChanged(context: ContentEventContext, docId: string): Promise<void> {
    const envelope: EventEnvelopeV1<DocChangedPayload> = {
      // Every change is its own message; the worker derives from what is stored when it runs.
      id: randomUUID(),
      type: DOC_CHANGED_EVENT,
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId: context.correlationId || randomUUID(),
      actor: { userId: context.userId, organizationId: context.organizationId },
      payload: { docId }
    }
    await this.amqp.publish(PLATFORM_EVENT_EXCHANGE, DOC_CHANGED_EVENT, envelope, {
      persistent: true,
      contentType: 'application/json',
      messageId: envelope.id,
      correlationId: envelope.correlationId
    })
  }
}
