import { randomUUID } from 'node:crypto'
import type { ContentAccess } from '~/application/use-cases/content/content-access'
import type {
  AssetRepository,
  AssetSearch,
  CollabTokenIssuer,
  ContentEventPublisher,
  DocCommentRepository,
  DocImportReader,
  DocRepository,
  JobRepository,
  MultipartStorage,
  NotificationRepository,
  ProjectRepository,
  PushDeviceRepository,
  SavedViewRepository,
  TagRepository,
  UploadSessionStore
} from '~/domain/content/content.ports'

import { Logger, Module } from '@nestjs/common'
import { CqrsModule } from '@nestjs/cqrs'

import { MongoDaoModule } from '@libs/mongo-dao'
import { collabTokenSecretFromEnvironment } from '@libs/server-collab'
import { assetSearchIndexFromEnvironment } from '@libs/server-elasticsearch'

import { CONTENT_COMMAND_HANDLERS } from '~/application/commands/content/content.commands'
import { DOC_COMMENT_HANDLERS } from '~/application/commands/content/doc-comment.cqrs'
import { NOTIFICATION_HANDLERS } from '~/application/commands/content/notification.cqrs'
import { CONTENT_QUERY_HANDLERS } from '~/application/queries/content/content.queries'
import { EnabledVideoSites } from '~/application/queries/platform/get-video-sites.query'
import { AssetUseCases, JobUseCases } from '~/application/use-cases/content/asset.use-cases'
import { CONTENT_ACCESS } from '~/application/use-cases/content/content-access'
import { DocCommentUseCases } from '~/application/use-cases/content/doc-comment.use-cases'
import { DocImportUseCases } from '~/application/use-cases/content/doc-import.use-cases'
import { DocUseCases } from '~/application/use-cases/content/doc.use-cases'
import { NotificationUseCases } from '~/application/use-cases/content/notification.use-cases'
import { ProjectUseCases, TagUseCases } from '~/application/use-cases/content/project.use-cases'
import { SavedViewUseCases } from '~/application/use-cases/content/saved-view.use-cases'
import { UploadUseCases } from '~/application/use-cases/content/upload.use-cases'
import {
  ASSET_REPOSITORY,
  ASSET_SEARCH,
  COLLAB_TOKEN_ISSUER,
  CONTENT_EVENT_PUBLISHER,
  DOC_COMMENT_REPOSITORY,
  DOC_IMPORT_READER,
  DOC_REPOSITORY,
  DOC_TEXT_STORE,
  DocTextStore,
  JOB_REPOSITORY,
  MULTIPART_STORAGE,
  NOTIFICATION_REPOSITORY,
  PROJECT_REPOSITORY,
  PUSH_DEVICE_REPOSITORY,
  SAVED_VIEW_REPOSITORY,
  TAG_REPOSITORY,
  UPLOAD_SESSION_STORE
} from '~/domain/content/content.ports'
import { createCollabTokenIssuer } from '~/infrastructure/content/collab-token.issuer'
import { ContentAccessPolicy } from '~/infrastructure/content/content-access.policy'
import { SchemaDocImportReader } from '~/infrastructure/content/doc-import.reader'
import { ElasticsearchAssetSearch } from '~/infrastructure/content/elasticsearch-asset-search'
import { MongoDocTextStore } from '~/infrastructure/content/mongo-doc-text.store'
import { PrismaAssetRepository, PrismaJobRepository } from '~/infrastructure/content/prisma-asset.repository'
import { PrismaDocCommentRepository } from '~/infrastructure/content/prisma-doc-comment.repository'
import { PrismaDocRepository } from '~/infrastructure/content/prisma-doc.repository'
import {
  PrismaNotificationRepository,
  PrismaPushDeviceRepository
} from '~/infrastructure/content/prisma-notification.repository'
import { PrismaProjectRepository, PrismaTagRepository } from '~/infrastructure/content/prisma-project.repository'
import { PrismaSavedViewRepository } from '~/infrastructure/content/prisma-saved-view.repository'
import { RabbitmqContentEventPublisher } from '~/infrastructure/content/rabbitmq-content-event.publisher'
import { RedisUploadSessionStore } from '~/infrastructure/content/redis-upload-session.store'
import { S3MultipartStorage } from '~/infrastructure/content/s3-multipart.storage'
import { PlatformModule } from '~/presentation/http/platform/platform.module'

import { AssetController, JobController, UsageController } from './asset.controller'
import { DocCommentController } from './doc-comment.controller'
import { DocController } from './doc.controller'
import { IngestController } from './ingest.controller'
import { NotificationController, PushDeviceController } from './notification.controller'
import { ProjectController, TagController } from './project.controller'
import { SavedViewController } from './saved-view.controller'
import { UploadController } from './upload.controller'

const now = () => new Date()

@Module({
  imports: [CqrsModule, MongoDaoModule.forFeature(), PlatformModule],
  controllers: [
    UploadController,
    AssetController,
    JobController,
    IngestController,
    UsageController,
    ProjectController,
    TagController,
    SavedViewController,
    DocController,
    DocCommentController,
    NotificationController,
    PushDeviceController
  ],
  providers: [
    { provide: ASSET_REPOSITORY, useClass: PrismaAssetRepository },
    { provide: JOB_REPOSITORY, useClass: PrismaJobRepository },
    { provide: PROJECT_REPOSITORY, useClass: PrismaProjectRepository },
    { provide: TAG_REPOSITORY, useClass: PrismaTagRepository },
    { provide: SAVED_VIEW_REPOSITORY, useClass: PrismaSavedViewRepository },
    { provide: DOC_REPOSITORY, useClass: PrismaDocRepository },
    { provide: DOC_COMMENT_REPOSITORY, useClass: PrismaDocCommentRepository },
    { provide: NOTIFICATION_REPOSITORY, useClass: PrismaNotificationRepository },
    { provide: PUSH_DEVICE_REPOSITORY, useClass: PrismaPushDeviceRepository },
    {
      provide: COLLAB_TOKEN_ISSUER,
      useFactory: () => createCollabTokenIssuer(collabTokenSecretFromEnvironment(process.env))
    },
    { provide: UPLOAD_SESSION_STORE, useClass: RedisUploadSessionStore },
    { provide: MULTIPART_STORAGE, useClass: S3MultipartStorage },
    { provide: CONTENT_EVENT_PUBLISHER, useClass: RabbitmqContentEventPublisher },
    { provide: CONTENT_ACCESS, useClass: ContentAccessPolicy },
    { provide: DOC_TEXT_STORE, useClass: MongoDocTextStore },
    {
      provide: ASSET_SEARCH,
      useFactory: () => new ElasticsearchAssetSearch(assetSearchIndexFromEnvironment(process.env))
    },
    {
      provide: UploadUseCases,
      useFactory: (
        sessions: UploadSessionStore,
        storage: MultipartStorage,
        assets: AssetRepository,
        events: ContentEventPublisher,
        access: ContentAccess
      ) => new UploadUseCases(sessions, storage, assets, events, access, randomUUID, now, new Logger('Upload')),
      inject: [UPLOAD_SESSION_STORE, MULTIPART_STORAGE, ASSET_REPOSITORY, CONTENT_EVENT_PUBLISHER, CONTENT_ACCESS]
    },
    {
      provide: AssetUseCases,
      useFactory: (
        assets: AssetRepository,
        storage: MultipartStorage,
        access: ContentAccess,
        search: AssetSearch,
        docText: DocTextStore
      ) => new AssetUseCases(assets, storage, access, now, search, docText),
      inject: [ASSET_REPOSITORY, MULTIPART_STORAGE, CONTENT_ACCESS, ASSET_SEARCH, DOC_TEXT_STORE]
    },
    {
      provide: JobUseCases,
      useFactory: (
        jobs: JobRepository,
        access: ContentAccess,
        events: ContentEventPublisher,
        assets: AssetRepository,
        videoSites: EnabledVideoSites
      ) => new JobUseCases(jobs, access, events, now, new Logger('Jobs'), assets, videoSites),
      inject: [JOB_REPOSITORY, CONTENT_ACCESS, CONTENT_EVENT_PUBLISHER, ASSET_REPOSITORY, EnabledVideoSites]
    },
    {
      provide: ProjectUseCases,
      useFactory: (projects: ProjectRepository, access: ContentAccess) =>
        new ProjectUseCases(projects, access, randomUUID, now),
      inject: [PROJECT_REPOSITORY, CONTENT_ACCESS]
    },
    {
      provide: TagUseCases,
      useFactory: (tags: TagRepository, access: ContentAccess) => new TagUseCases(tags, access, randomUUID, now),
      inject: [TAG_REPOSITORY, CONTENT_ACCESS]
    },
    {
      provide: SavedViewUseCases,
      useFactory: (views: SavedViewRepository, assets: AssetRepository, access: ContentAccess) =>
        new SavedViewUseCases(views, assets, access, randomUUID, now),
      inject: [SAVED_VIEW_REPOSITORY, ASSET_REPOSITORY, CONTENT_ACCESS]
    },
    {
      provide: DocUseCases,
      useFactory: (
        docs: DocRepository,
        assets: AssetRepository,
        access: ContentAccess,
        tokens: CollabTokenIssuer,
        docText: DocTextStore
      ) => new DocUseCases(docs, assets, access, tokens, docText, randomUUID, now),
      inject: [DOC_REPOSITORY, ASSET_REPOSITORY, CONTENT_ACCESS, COLLAB_TOKEN_ISSUER, DOC_TEXT_STORE]
    },
    {
      provide: DocImportUseCases,
      useFactory: (docs: DocUseCases, reader: DocImportReader, docText: DocTextStore, events: ContentEventPublisher) =>
        new DocImportUseCases(docs, reader, docText, events, now, (docId, error) =>
          new Logger('DocImport').warn(`Imported document ${docId} was not announced for indexing: ${String(error)}`)
        ),
      inject: [DocUseCases, DOC_IMPORT_READER, DOC_TEXT_STORE, CONTENT_EVENT_PUBLISHER]
    },
    { provide: DOC_IMPORT_READER, useClass: SchemaDocImportReader },
    {
      provide: DocCommentUseCases,
      useFactory: (docs: DocRepository, comments: DocCommentRepository, access: ContentAccess) =>
        new DocCommentUseCases(docs, comments, access, randomUUID, now),
      inject: [DOC_REPOSITORY, DOC_COMMENT_REPOSITORY, CONTENT_ACCESS]
    },
    {
      provide: NotificationUseCases,
      useFactory: (notifications: NotificationRepository, devices: PushDeviceRepository, access: ContentAccess) =>
        new NotificationUseCases(notifications, devices, access, now),
      inject: [NOTIFICATION_REPOSITORY, PUSH_DEVICE_REPOSITORY, CONTENT_ACCESS]
    },
    ...DOC_COMMENT_HANDLERS,
    ...NOTIFICATION_HANDLERS,
    ...CONTENT_COMMAND_HANDLERS,
    ...CONTENT_QUERY_HANDLERS
  ]
})
export class ContentModule {}
