import { randomUUID } from 'node:crypto'
import type { DocChangedPayload } from '@libs/asset-contract'
import type { EventEnvelopeV1 } from '@libs/platform-contract'

import { Inject, Injectable } from '@nestjs/common'

import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'

import { DOC_CHANGED_EVENT } from '@libs/asset-contract'
import { PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'

import { DocChangeAnnouncer } from '~/domain/doc-change.announcer'

/** Stands in for the person when a save has no session behind it (the last editor already left). */
export const COLLAB_SERVICE_ACTOR = 'service:collab'

@Injectable()
export class RabbitmqDocChangeAnnouncer extends DocChangeAnnouncer {
  constructor(@Inject(AmqpConnection) private readonly amqp: AmqpConnection) {
    super()
  }

  async docChanged(input: { docId: string; organizationId: string; userId: string | null }): Promise<void> {
    const envelope: EventEnvelopeV1<DocChangedPayload> = {
      // Every save is its own message; the worker derives from what is stored when it runs.
      id: randomUUID(),
      type: DOC_CHANGED_EVENT,
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId: randomUUID(),
      actor: { userId: input.userId ?? COLLAB_SERVICE_ACTOR, organizationId: input.organizationId },
      payload: { docId: input.docId }
    }
    await this.amqp.publish(PLATFORM_EVENT_EXCHANGE, DOC_CHANGED_EVENT, envelope, {
      persistent: true,
      contentType: 'application/json',
      messageId: envelope.id,
      correlationId: envelope.correlationId
    })
  }
}
