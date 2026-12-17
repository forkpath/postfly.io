import { randomUUID } from 'node:crypto'
import type { JobDispatchPayload } from '@libs/asset-contract'
import type { EventEnvelopeV1 } from '@libs/platform-contract'

import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common'

import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'

import { JOB_DISPATCH_EVENT, jobQueueName, jobQueueOf, jobTypeSchema } from '@libs/asset-contract'
import { PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'

import { schedulerEnabled } from './job-queues'
import { JobStore } from './job.store'

const positive = (value: string | undefined, fallback: number) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

/**
 * The publisher writes the job row first and the message second, so a crash in between leaves a
 * queued job nobody was told about. This sweep finds such jobs and delivers them again; the inbox
 * makes a duplicate of a message that did arrive harmless.
 */
@Injectable()
export class JobScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(JobScheduler.name)
  private readonly intervalMs = positive(process.env['WORKER_SCHEDULER_INTERVAL_MS'], 30_000)
  private readonly staleAfterMs = positive(process.env['WORKER_SCHEDULER_STALE_MS'], 60_000)
  private timer?: NodeJS.Timeout
  private sweeping = false

  constructor(
    private readonly jobs: JobStore,
    private readonly amqp: AmqpConnection
  ) {}

  onApplicationBootstrap(): void {
    if (!schedulerEnabled()) return
    this.timer = setInterval(() => void this.tick(), this.intervalMs)
    this.timer.unref()
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer)
  }

  private async tick(): Promise<void> {
    if (this.sweeping) return
    this.sweeping = true
    try {
      const count = await this.sweep(new Date())
      if (count > 0) this.logger.warn(`Re-delivered ${count} queued job(s)`)
    } catch (error) {
      this.logger.error(`Job sweep failed: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.sweeping = false
    }
  }

  async sweep(now: Date, limit = 100): Promise<number> {
    let delivered = 0
    for (const job of await this.jobs.stale(new Date(now.getTime() - this.staleAfterMs), limit)) {
      const type = jobTypeSchema.safeParse(job.type)
      if (!type.success) continue
      // Claim before publishing so two schedulers do not both re-deliver the same job.
      if (!(await this.jobs.touch(job, now))) continue
      const envelope: EventEnvelopeV1<JobDispatchPayload> = {
        // Same id as the original message: if that one was processed after all, this one is ignored.
        id: job.id,
        type: JOB_DISPATCH_EVENT,
        version: 1,
        occurredAt: now.toISOString(),
        correlationId: randomUUID(),
        actor: { userId: job.userId, organizationId: job.organizationId },
        payload: { jobId: job.id }
      }
      await this.amqp.publish(PLATFORM_EVENT_EXCHANGE, jobQueueName(jobQueueOf(type.data)), envelope, {
        persistent: true,
        contentType: 'application/json',
        messageId: envelope.id,
        correlationId: envelope.correlationId
      })
      delivered += 1
    }
    return delivered
  }
}
