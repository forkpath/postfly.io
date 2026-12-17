import { Module } from '@nestjs/common'
import { CqrsModule } from '@nestjs/cqrs'

import { GetFeatureFlagsHandler } from '~/application/queries/platform/get-feature-flags.query'
import { FEATURE_FLAG_STORE } from '~/domain/ports/feature-flag.port'
import { PrismaFeatureFlagStore } from '~/infrastructure/repositories/feature-flag.repository'

import { FlagsController } from './flags.controller'

@Module({
  imports: [CqrsModule],
  controllers: [FlagsController],
  providers: [{ provide: FEATURE_FLAG_STORE, useClass: PrismaFeatureFlagStore }, GetFeatureFlagsHandler]
})
export class PlatformModule {}
