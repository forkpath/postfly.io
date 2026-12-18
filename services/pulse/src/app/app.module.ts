import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'

import { DocContentDao, MongoDaoModule } from '@libs/mongo-dao'
import { PgDaoModule } from '@libs/pg-dao'
import { collabTokenSecretFromEnvironment, createCollabServer, createCollabTokenCodec } from '@libs/server-collab'
import { RedisModule } from '@libs/server-redis'

import { AuthorizePulseUseCase } from '~/application/authorize-pulse.usecase'
import { CollabContentStoreService } from '~/application/collab-content.store'
import { CollabDocumentRepository } from '~/domain/collab-document.repository'
import { PulseAccessRepository } from '~/domain/pulse-access.repository'
import { PrismaCollabDocumentRepository } from '~/infrastructure/prisma-collab-document.repository'
import { PrismaPulseAccessRepository } from '~/infrastructure/prisma-pulse-access.repository'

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
  }
})

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: process.env.NODE_ENV === 'test', load: [pulseConfig] }),
    PgDaoModule.register(),
    MongoDaoModule.register(),
    RedisModule.register()
  ],
  controllers: [AppController],
  providers: [
    AppService,
    PulseGateway,
    AuthorizePulseUseCase,
    { provide: PulseAccessRepository, useClass: PrismaPulseAccessRepository },
    { provide: CollabDocumentRepository, useClass: PrismaCollabDocumentRepository },
    CollabGateway,
    {
      provide: COLLAB_SERVER,
      // Every pulse instance shares document changes through Redis, so two people editing the same
      // document stay in sync whichever instance each of them reached.
      useFactory: (contents: DocContentDao, documents: CollabDocumentRepository) =>
        createCollabServer({
          tokens: createCollabTokenCodec(collabTokenSecretFromEnvironment(process.env)),
          store: new CollabContentStoreService(contents, documents),
          redis: {
            host: process.env['REDIS_HOST'] || 'localhost',
            port: Number(process.env['REDIS_PORT'] || 6379),
            password: process.env['REDIS_PASSWORD'] || undefined
          }
        }),
      inject: [DocContentDao, CollabDocumentRepository]
    }
  ]
})
export class AppModule {}
