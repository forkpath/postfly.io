import { Module } from '@nestjs/common'
import { CqrsModule } from '@nestjs/cqrs'

import { GetFeatureFlagsHandler } from '~/application/queries/platform/get-feature-flags.query'
import { EnabledVideoSites, GetVideoSitesHandler } from '~/application/queries/platform/get-video-sites.query'
import { FEATURE_FLAG_STORE } from '~/domain/ports/feature-flag.port'
import { VIDEO_SITE_STORE } from '~/domain/ports/video-site.port'
import { PrismaFeatureFlagStore } from '~/infrastructure/repositories/feature-flag.repository'
import { PrismaVideoSiteStore } from '~/infrastructure/repositories/video-site.repository'

import { FlagsController } from './flags.controller'
import { VideoSitesController } from './video-sites.controller'

@Module({
  imports: [CqrsModule],
  controllers: [FlagsController, VideoSitesController],
  providers: [
    { provide: FEATURE_FLAG_STORE, useClass: PrismaFeatureFlagStore },
    { provide: VIDEO_SITE_STORE, useClass: PrismaVideoSiteStore },
    GetFeatureFlagsHandler,
    EnabledVideoSites,
    GetVideoSitesHandler
  ],
  exports: [EnabledVideoSites]
})
export class PlatformModule {}
