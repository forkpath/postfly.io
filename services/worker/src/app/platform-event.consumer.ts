import { Injectable, Logger } from '@nestjs/common'

import { AmqpConnection, Nack, RabbitSubscribe } from '@golevelup/nestjs-rabbitmq'

import {
  EventEnvelopeV1,
  isEventEnvelopeV1,
  PLATFORM_EVENT_DLX,
  PLATFORM_EVENT_EXCHANGE,
  PLATFORM_SMOKE_EVENT
} from '@libs/platform-contract'
import { jobRetryRoute, platformRetryQueue } from '@libs/server-rabbitmq'

import { InboxService } from './inbox.service'
import { PlatformHandlerRegistry } from './platform-handler.registry'

/** Where one queue's messages are tracked, retried and dead-lettered. */
export interface DeliveryRoute {
  /** Inbox namespace; the same message id may be processed once per consumer. */
  consumer: string
  /** Routing key of this queue's dead-letter queue on the dead-letter exchange. */
  deadLetterKey: string
  /** Hands a copy to a delay queue and reports the delay actually applied. */
  retry(channel: RetryChannel, body: Buffer, options: Record<string, unknown>, delayMs: number): Promise<number>
}

interface RetryChannel {
  sendToQueue(queue: string, body: Buffer, options: never): Promise<unknown>
  publish(exchange: string, routingKey: string, body: Buffer, options: never): Promise<unknown>
}

export const SMOKE_ROUTE: DeliveryRoute = {
  consumer: 'worker.platform.v1',
  deadLetterKey: PLATFORM_SMOKE_EVENT,
  async retry(channel, body, options, delayMs) {
    const queue = platformRetryQueue(delayMs)
    await channel.sendToQueue(queue.name, body, options as never)
    return queue.delayMs
  }
}

/** Job queues share delay queues; the routing key carries the queue the retry returns to. */
export function jobRoute(queue: string): DeliveryRoute {
  return {
    consumer: `worker.${queue}.v1`,
    deadLetterKey: queue,
    async retry(channel, body, options, delayMs) {
      const route = jobRetryRoute(queue, delayMs)
      await channel.publish(route.exchange, route.routingKey, body, options as never)
      return route.delayMs
    }
  }
}

interface RawMessage {
  properties?: {
    headers?: Record<string, unknown>
    correlationId?: string
    messageId?: string
  }
}

export const MAX_ATTEMPTS = 5

export function retryDelayMs(attempt: number, random = Math.random): number {
  const base = Math.min(300_000, 5_000 * 2 ** Math.max(0, attempt - 1))
  return Math.round(base * (0.8 + random() * 0.4))
}

@Injectable()
export class PlatformEventConsumer {
  private readonly logger = new Logger(PlatformEventConsumer.name)

  constructor(
    private readonly amqp: AmqpConnection,
    private readonly inbox: InboxService,
    private readonly registry: PlatformHandlerRegistry
  ) {}

  @RabbitSubscribe({
    exchange: PLATFORM_EVENT_EXCHANGE,
    routingKey: PLATFORM_SMOKE_EVENT,
    queue: 'platform.smoke',
    queueOptions: {
      durable: true,
      deadLetterExchange: PLATFORM_EVENT_DLX,
      deadLetterRoutingKey: PLATFORM_SMOKE_EVENT
    }
  })
  consume(value: unknown, raw: RawMessage): Promise<Nack | void> {
    return this.deliver(value, raw, SMOKE_ROUTE)
  }

  /** At-least-once delivery with an inbox: run once per message id, retry with backoff, then dead-letter. */
  async deliver(value: unknown, raw: RawMessage, route: DeliveryRoute): Promise<Nack | void> {
    const consumer = route.consumer
    if (!isEventEnvelopeV1(value)) {
      await this.deadLetter(value, 'unsupported-or-invalid-envelope', raw, route)
      return
    }

    const envelope = value as EventEnvelopeV1<unknown>
    const handler = this.registry.resolve(envelope.type, envelope.version)
    if (!handler) {
      await this.deadLetter(envelope, 'handler-version-not-supported', raw, route)
      return
    }

    const claimed = await this.inbox.claim({
      consumer,
      messageId: envelope.id,
      eventType: envelope.type,
      version: envelope.version
    })
    if (!claimed) {
      const delay = await this.inbox.retryAfter(consumer, envelope.id)
      if (delay !== undefined) {
        // A restarted consumer can see a lease left by a crashed process.
        // Confirm a delayed copy before acknowledging this delivery.
        await this.retry(envelope, this.attempt(raw), raw, route, delay)
      } else {
        this.logger.debug(`Processed duplicate ignored: ${envelope.id}`)
      }
      return
    }

    const attempt = this.attempt(raw)
    try {
      await handler(envelope, { attempt, maxAttempts: MAX_ATTEMPTS })
      await this.inbox.complete(consumer, envelope.id, claimed)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      if (attempt >= MAX_ATTEMPTS) {
        if (!(await this.inbox.fail(consumer, envelope.id, reason, false, claimed))) return
        await this.deadLetter(envelope, reason, raw, route)
        return
      }

      if (!(await this.inbox.fail(consumer, envelope.id, reason, true, claimed))) return
      await this.retry(envelope, attempt + 1, raw, route)
    }
  }

  private attempt(raw: RawMessage): number {
    const candidate = Number(raw.properties?.headers?.['x-attempt'] ?? 1)
    return Number.isInteger(candidate) && candidate > 0 ? candidate : 1
  }

  private async retry(
    envelope: EventEnvelopeV1<unknown>,
    attempt: number,
    raw: RawMessage,
    route: DeliveryRoute,
    delay = retryDelayMs(attempt - 1)
  ) {
    const options = (delayMs: number) => ({
      persistent: true,
      contentType: 'application/json',
      messageId: envelope.id,
      correlationId: raw.properties?.correlationId ?? envelope.correlationId,
      headers: { 'x-attempt': attempt, 'x-retry-delay-ms': delayMs }
    })
    const applied = await route.retry(
      this.amqp.managedChannel as never,
      Buffer.from(JSON.stringify(envelope)),
      options(platformRetryQueue(delay).delayMs),
      delay
    )
    this.logger.warn(`Message ${envelope.id} scheduled for attempt ${attempt} in ${applied}ms`)
  }

  private async deadLetter(value: unknown, reason: string, raw: RawMessage, route: DeliveryRoute) {
    await this.amqp.publish(PLATFORM_EVENT_DLX, route.deadLetterKey, value, {
      persistent: true,
      messageId: raw.properties?.messageId,
      correlationId: raw.properties?.correlationId,
      headers: { ...raw.properties?.headers, 'x-dead-letter-reason': reason }
    })
    this.logger.error(`Message moved to DLQ: ${reason}`)
  }
}
