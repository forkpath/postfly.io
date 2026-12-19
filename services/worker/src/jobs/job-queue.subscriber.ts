import type { JobDispatchPayload } from '@libs/asset-contract'

import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common'

import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'

import {
  ASSET_CREATED_EVENT,
  assetCreatedPayloadSchema,
  JOB_DISPATCH_EVENT,
  JOB_QUEUE_TRIGGERS,
  jobDispatchPayloadSchema,
  jobQueueName
} from '@libs/asset-contract'
import { PLATFORM_EVENT_DLX, PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'
import { jobRetryBindings } from '@libs/server-rabbitmq'

import { jobRoute, PlatformEventConsumer } from '~/app/platform-event.consumer'
import { PlatformHandlerRegistry } from '~/app/platform-handler.registry'

import { IngestImageJob } from './ingest-image.job'
import { IngestUrlJob } from './ingest-url.job'
import { IngestVideoJob } from './ingest-video.job'
import { IngestWebJob } from './ingest-web.job'
import { enabledJobQueues } from './job-queues'
import { JobRunner } from './job-runner'
import { PermanentJobError } from './job.error'
import { MediaMetadataJob } from './media-metadata.job'
import { MediaPreviewJob } from './media-preview.job'

/**
 * One durable queue per queue group (jobs.media, jobs.ai, ...). Each receives the business events
 * that start its work, direct re-deliveries under its own name, and its own retries.
 */
@Injectable()
export class JobQueueSubscriber implements OnApplicationBootstrap {
  private readonly logger = new Logger(JobQueueSubscriber.name)

  constructor(
    private readonly amqp: AmqpConnection,
    private readonly consumer: PlatformEventConsumer,
    registry: PlatformHandlerRegistry,
    runner: JobRunner,
    mediaMetadata: MediaMetadataJob,
    mediaPreview: MediaPreviewJob,
    ingestImage: IngestImageJob,
    ingestWeb: IngestWebJob,
    ingestVideo: IngestVideoJob,
    ingestUrl: IngestUrlJob
  ) {
    runner.register('media.extract-metadata', mediaMetadata)
    runner.register('media.make-preview', mediaPreview)
    runner.register('ingest.image', ingestImage)
    runner.register('ingest.web', ingestWeb)
    runner.register('ingest.video', ingestVideo)
    runner.register('ingest.url', ingestUrl)

    registry.register<unknown>(ASSET_CREATED_EVENT, 1, (envelope, context) => {
      const payload = assetCreatedPayloadSchema.safeParse(envelope.payload)
      if (!payload.success) throw new PermanentJobError('invalid_payload', 'asset.created payload is invalid')
      return runner.run(envelope, context, payload.data.jobId)
    })
    registry.register<JobDispatchPayload>(JOB_DISPATCH_EVENT, 1, (envelope, context) => {
      const payload = jobDispatchPayloadSchema.safeParse(envelope.payload)
      if (!payload.success) throw new PermanentJobError('invalid_payload', 'job.dispatch payload is invalid')
      return runner.run(envelope, context, payload.data.jobId)
    })
  }

  async onApplicationBootstrap(): Promise<void> {
    for (const group of enabledJobQueues()) {
      const queue = jobQueueName(group)
      const route = jobRoute(queue)
      await this.amqp.createSubscriber(
        (value: unknown, raw: unknown) => this.consumer.deliver(value, raw as never, route),
        {
          exchange: PLATFORM_EVENT_EXCHANGE,
          routingKey: [...JOB_QUEUE_TRIGGERS[group], queue, ...jobRetryBindings(queue)],
          queue,
          queueOptions: { durable: true, deadLetterExchange: PLATFORM_EVENT_DLX, deadLetterRoutingKey: queue }
        },
        `jobs:${group}`
      )
    }
    this.logger.log(`Consuming job queues: ${enabledJobQueues().join(', ') || 'none'}`)
  }
}
