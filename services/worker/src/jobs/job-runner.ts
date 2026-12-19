import type { JobRow } from './job.store'
import type { JobType } from '@libs/asset-contract'
import type { EventEnvelopeV1 } from '@libs/platform-contract'
import type { DeliveryContext } from '~/app/platform-handler.registry'

import { Injectable, Logger } from '@nestjs/common'

import { jobTypeSchema } from '@libs/asset-contract'

import { JobFinishedPublisher } from '~/notify/job-finished.publisher'

import { JobEventsPublisher } from './job-events.publisher'
import { jobErrorOf, PermanentJobError } from './job.error'
import { JobStore } from './job.store'

export interface JobHandler {
  run(job: JobRow, report: (progress: number) => Promise<void>): Promise<void>
  /** Called once when the job ends in `failed`, to leave the things it was working on in a clear state. */
  failed?(job: JobRow): Promise<void>
}

/**
 * Runs one job for one delivery. The job row is the durable state: it moves to running, then to
 * succeeded, back to queued (another attempt will follow) or failed, and every move is announced.
 */
@Injectable()
export class JobRunner {
  private readonly logger = new Logger(JobRunner.name)
  private readonly handlers = new Map<JobType, JobHandler>()

  constructor(
    private readonly jobs: JobStore,
    private readonly events: JobEventsPublisher,
    private readonly finished: JobFinishedPublisher
  ) {}

  register(type: JobType, handler: JobHandler): void {
    this.handlers.set(type, handler)
  }

  async run(envelope: EventEnvelopeV1<unknown>, context: DeliveryContext, jobId: string): Promise<void> {
    const organizationId = envelope.actor.organizationId
    if (!organizationId) throw new PermanentJobError('missing_organization', 'Job message has no organization')

    // The organization comes from the envelope the publisher signed off on, never from the job id alone.
    const job = await this.jobs.find(organizationId, jobId)
    if (!job) {
      this.logger.debug(`Job ${jobId} no longer exists; nothing to do`)
      return
    }
    if (job.status !== 'queued' && job.status !== 'running') return

    const now = () => new Date()
    const running = await this.jobs.start(job.id, now())
    if (!running) return
    await this.events.updated(running, envelope.correlationId)

    const type = jobTypeSchema.safeParse(running.type)
    const handler = type.success ? this.handlers.get(type.data) : undefined
    try {
      if (!handler) throw new PermanentJobError('unsupported_job_type', `No handler for job type ${running.type}`)
      await handler.run(running, async progress => {
        const advanced = await this.jobs.progress(running.id, progress)
        if (advanced) await this.events.updated(advanced, envelope.correlationId)
      })
      const done = await this.jobs.succeed(running.id, now())
      if (done) {
        await this.events.updated(done, envelope.correlationId)
        await this.finished.finished(done, envelope.correlationId)
      }
    } catch (error) {
      const permanent = error instanceof PermanentJobError
      const final = permanent || context.attempt >= context.maxAttempts
      const failed = await this.jobs.fail(running.id, jobErrorOf(error), final, now())
      if (failed) {
        if (final) await handler?.failed?.(failed)
        await this.events.updated(failed, envelope.correlationId)
        if (final) await this.finished.finished(failed, envelope.correlationId)
      }
      // A permanent failure is a finished job, not a poisoned message: acknowledge it.
      if (!permanent) throw error
      this.logger.warn(`Job ${running.id} failed permanently: ${jobErrorOf(error).code}`)
    }
  }
}
