import type { AmqpConnection } from '@golevelup/nestjs-rabbitmq'

import { describe, expect, it, vi } from 'vitest'

import { DOC_CHANGED_EVENT, docChangedPayloadSchema } from '@libs/asset-contract'
import { isEventEnvelopeV1, PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'

import { COLLAB_SERVICE_ACTOR, RabbitmqDocChangeAnnouncer } from './rabbitmq-doc-change.announcer'

const DOC_ID = '3f0d7c1e-6a51-4f0e-9a7e-2d3f6b8c9a10'

function harness() {
  const publish = vi.fn(async () => true)
  const announcer = new RabbitmqDocChangeAnnouncer({ publish } as unknown as AmqpConnection)
  const sent = (call: number) => {
    const [exchange, routingKey, envelope, options] = publish.mock.calls[call] as unknown as [
      string,
      string,
      unknown,
      { persistent: boolean; messageId: string; correlationId: string }
    ]
    return { exchange, routingKey, envelope, options }
  }
  return { announcer, publish, sent }
}

describe('@m1.2 RabbitmqDocChangeAnnouncer', () => {
  it('publishes a persistent doc.changed envelope that names the document, its organization and the editor', async () => {
    const h = harness()
    await h.announcer.docChanged({ docId: DOC_ID, organizationId: 'org-1', userId: 'user-1' })

    const { exchange, routingKey, envelope, options } = h.sent(0)
    expect(exchange).toBe(PLATFORM_EVENT_EXCHANGE)
    expect(routingKey).toBe(DOC_CHANGED_EVENT)
    expect(isEventEnvelopeV1(envelope)).toBe(true)
    expect(envelope).toMatchObject({
      type: DOC_CHANGED_EVENT,
      version: 1,
      actor: { userId: 'user-1', organizationId: 'org-1' },
      payload: { docId: DOC_ID }
    })
    expect(docChangedPayloadSchema.safeParse((envelope as { payload: unknown }).payload).success).toBe(true)
    expect(options).toMatchObject({ persistent: true, messageId: (envelope as { id: string }).id })
  })

  it('gives every save its own message id, and names the service when nobody is connected any more', async () => {
    const h = harness()
    await h.announcer.docChanged({ docId: DOC_ID, organizationId: 'org-1', userId: null })
    await h.announcer.docChanged({ docId: DOC_ID, organizationId: 'org-1', userId: null })

    expect(h.sent(0).options.messageId).not.toBe(h.sent(1).options.messageId)
    expect(h.sent(0).envelope).toMatchObject({ actor: { userId: COLLAB_SERVICE_ACTOR, organizationId: 'org-1' } })
    expect(isEventEnvelopeV1(h.sent(0).envelope)).toBe(true)
  })
})
