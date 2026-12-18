import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'

import { restoreDocState } from '@libs/doc-schema'
import { DocContentDao, DocSnapshotDao, MongoDaoModule } from '@libs/mongo-dao'
import { PgDaoModule } from '@libs/pg-dao'
import { collabTokenSecretFromEnvironment, createCollabServer, createCollabTokenCodec } from '@libs/server-collab'
import { RabbitmqModule } from '@libs/server-rabbitmq'
import { RedisModule } from '@libs/server-redis'

import { AuthorizePulseUseCase } from '~/application/authorize-pulse.usecase'
import { CollabContentStoreService } from '~/application/collab-content.store'
import { CollabVersionStoreService } from '~/application/collab-version.store'
import { CollabDocumentRepository } from '~/domain/collab-document.repository'
import { DocChangeAnnouncer } from '~/domain/doc-change.announcer'
import { PulseAccessRepository } from '~/domain/pulse-access.repository'
import { PrismaCollabDocumentRepository } from '~/infrastructure/prisma-collab-document.repository'
import { PrismaPulseAccessRepository } from '~/infrastructure/prisma-pulse-access.repository'
import { RabbitmqDocChangeAnnouncer } from '~/infrastructure/rabbitmq-doc-change.announcer'

import { AppController } from './app.controller'
import { AppService } from './app.service'
import { COLLAB_SERVER, CollabGateway } from './collab.gateway'
import { PulseGateway } from './pulse.gateway'

const pulseConfig = () => ({
  mongo: {
    host: process.env['MONGO_HOST'] || 'localhost',
    port: Number(process.env['MONGO_PORT'] || 27017),
    username: process.env['MONGO_INITDB_ROOT_USERNAME'] || 'mongo_user',
    password: process.env['MONGO_INITDB_ROOT_PASSWORD'] || 'mongo_password',
    database: process.env['MONGO_INITDB_DATABASE'] || 'mongo_db'
  },
  redis: {
    host: process.env['REDIS_HOST'] || 'localhost',
    port: Number(process.env['REDIS_PORT'] || 6379),
    password: process.env['REDIS_PASSWORD'] || ''
  },
  rabbitmq: {
    uri: process.env['RABBITMQ_URI'] || 'amqp://localhost:5672',
    exchangeName: process.env['RABBITMQ_EXCHANGE_NAME'] || 'core',
    exchangeType: (process.env['RABBITMQ_EXCHANGE_TYPE'] as 'direct' | 'topic' | 'fanout') || 'direct'
  }
})

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: process.env.NODE_ENV === 'test', load: [pulseConfig] }),
    PgDaoModule.register(),
    MongoDaoModule.register(),
    RedisModule.register(),
    // Saved documents are announced as doc.changed for the worker (word count, search).
    RabbitmqModule.register()
  ],
  controllers: [AppController],
  providers: [
    AppService,
    PulseGateway,
    AuthorizePulseUseCase,
    { provide: PulseAccessRepository, useClass: PrismaPulseAccessRepository },
    { provide: CollabDocumentRepository, useClass: PrismaCollabDocumentRepository },
    { provide: DocChangeAnnouncer, useClass: RabbitmqDocChangeAnnouncer },
    CollabGateway,
    {
      provide: COLLAB_SERVER,
      // Every pulse instance shares document changes through Redis, so two people editing the same
      // document stay in sync whichever instance each of them reached.
      useFactory: (
        contents: DocContentDao,
        documents: CollabDocumentRepository,
        changes: DocChangeAnnouncer,
        snapshots: DocSnapshotDao
      ) =>
        createCollabServer({
          tokens: createCollabTokenCodec(collabTokenSecretFromEnvironment(process.env)),
          store: new CollabContentStoreService(contents, documents),
          // A failed announcement is logged by the collaboration server; the next save announces again.
          onStored: event => changes.docChanged(event),
          versions: { store: new CollabVersionStoreService(snapshots, documents), restore: restoreDocState },
          redis: {
            host: process.env['REDIS_HOST'] || 'localhost',
            port: Number(process.env['REDIS_PORT'] || 6379),
            password: process.env['REDIS_PASSWORD'] || undefined
          }
        }),
      inject: [DocContentDao, CollabDocumentRepository, DocChangeAnnouncer, DocSnapshotDao]
    }
  ]
})
export class AppModule {}
