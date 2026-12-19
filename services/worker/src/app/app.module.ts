import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'

import { JOB_QUEUES, jobQueueName } from '@libs/asset-contract'
import { MongoDaoModule } from '@libs/mongo-dao'
import { PgDaoModule } from '@libs/pg-dao'
import { ASSET_SEARCH_INDEX, assetSearchIndexFromEnvironment } from '@libs/server-elasticsearch'
import { RabbitmqModule } from '@libs/server-rabbitmq'
import { RedisModule } from '@libs/server-redis'

import { DocChangedHandler } from '~/jobs/doc-changed.handler'
import { IngestImageJob, PUBLIC_FETCH } from '~/jobs/ingest-image.job'
import { IngestUrlJob } from '~/jobs/ingest-url.job'
import { IngestVideoJob } from '~/jobs/ingest-video.job'
import { IngestWebJob } from '~/jobs/ingest-web.job'
import { JobDispatcher } from '~/jobs/job-dispatch'
import { JobEventsPublisher } from '~/jobs/job-events.publisher'
import { JobQueueSubscriber } from '~/jobs/job-queue.subscriber'
import { JobRunner } from '~/jobs/job-runner'
import { JobScheduler } from '~/jobs/job-scheduler'
import { JobStore } from '~/jobs/job.store'
import { MediaMetadataJob } from '~/jobs/media-metadata.job'
import { FfmpegMediaPreviewer, MEDIA_PREVIEWER } from '~/jobs/media-preview'
import { MediaPreviewJob } from '~/jobs/media-preview.job'
import { FfprobeMediaProbe, MEDIA_PROBE } from '~/jobs/media-probe'
import { FfmpegMediaThumbnailer, MEDIA_THUMBNAILER } from '~/jobs/media-thumbnail'
import { ObjectStorage } from '~/jobs/object-storage'
import { fetchPublic } from '~/jobs/public-fetch'
import { SearchIndexer } from '~/jobs/search-indexer'
import { TrashPurger } from '~/jobs/trash-purger'
import { fetchVideo, VIDEO_FETCH } from '~/jobs/video-fetch'
import { JobFinishedHandler } from '~/notify/job-finished.handler'
import { JobFinishedPublisher } from '~/notify/job-finished.publisher'
import { PUSH_SENDER, pushSenderFromEnvironment } from '~/notify/push-sender'

import { InboxService } from './inbox.service'
import { PlatformEventConsumer } from './platform-event.consumer'
import { PlatformHandlerRegistry } from './platform-handler.registry'
import { WorkerHealthController } from './worker-health.controller'

const workerConfig = () => ({
  mongo: {
    host: process.env['MONGO_HOST'] || 'localhost',
    port: parseInt(process.env['MONGO_PORT'] as string, 10) || 27017,
    username: process.env['MONGO_INITDB_ROOT_USERNAME'] || 'mongo_user',
    password: process.env['MONGO_INITDB_ROOT_PASSWORD'] || 'mongo_password',
    database: process.env['MONGO_INITDB_DATABASE'] || 'mongo_db'
  },
  redis: {
    host: process.env['REDIS_HOST'] || 'localhost',
    port: Number(process.env['REDIS_PORT'] || 6379),
    password: process.env['REDIS_PASSWORD'] || ''
  },
  storage: {
    accessKeyId: process.env['STORAGE_ACCESS_KEY_ID'] || '',
    accessKeySecret: process.env['STORAGE_ACCESS_KEY_SECRET'] || '',
    bucket: process.env['STORAGE_BUCKET'] || 'postfly',
    region: process.env['STORAGE_REGION'] || 'us-east-1',
    endpoint: process.env['STORAGE_END_POINT'] || ''
  },
  rabbitmq: {
    uri: process.env['RABBITMQ_URI'] || 'amqp://localhost:5672',
    exchangeName: process.env['RABBITMQ_EXCHANGE_NAME'] || 'core',
    exchangeType: (process.env['RABBITMQ_EXCHANGE_TYPE'] as 'direct' | 'topic' | 'fanout') || 'direct'
  }
})

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      load: [workerConfig]
    }),
    PgDaoModule.register(),
    MongoDaoModule.forRoot(),
    MongoDaoModule.forFeature(),
    // job.updated reaches clients through the Redis channel pulse listens on.
    RedisModule.register(),
    RabbitmqModule.register({ workerQueues: true, jobQueues: JOB_QUEUES.map(jobQueueName) })
  ],
  controllers: [WorkerHealthController],
  providers: [
    InboxService,
    PlatformHandlerRegistry,
    PlatformEventConsumer,
    JobStore,
    JobEventsPublisher,
    JobFinishedPublisher,
    JobRunner,
    ObjectStorage,
    { provide: MEDIA_PROBE, useClass: FfprobeMediaProbe },
    { provide: MEDIA_THUMBNAILER, useClass: FfmpegMediaThumbnailer },
    { provide: MEDIA_PREVIEWER, useClass: FfmpegMediaPreviewer },
    JobDispatcher,
    MediaMetadataJob,
    MediaPreviewJob,
    { provide: PUBLIC_FETCH, useValue: fetchPublic },
    IngestImageJob,
    IngestWebJob,
    { provide: VIDEO_FETCH, useValue: fetchVideo },
    IngestVideoJob,
    IngestUrlJob,
    DocChangedHandler,
    // PUSH_PROVIDER unset: notifications are written for the apps to list and nothing is pushed.
    { provide: PUSH_SENDER, useFactory: () => pushSenderFromEnvironment(process.env) },
    JobFinishedHandler,
    JobQueueSubscriber,
    JobScheduler,
    TrashPurger,
    // No Elasticsearch host configured: nothing is indexed and search matches titles only.
    { provide: ASSET_SEARCH_INDEX, useFactory: () => assetSearchIndexFromEnvironment(process.env) },
    SearchIndexer
  ]
})
export class AppModule {}
