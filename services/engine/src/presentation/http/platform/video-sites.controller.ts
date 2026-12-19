import type { ListVideoSitesRes, VideoSiteRule } from '@libs/asset-contract'

import { Controller, Get } from '@nestjs/common'
import { QueryBus } from '@nestjs/cqrs'

import { AllowAnonymous } from '@libs/auth-server/nest'

import { GetVideoSitesQuery } from '~/application/queries/platform/get-video-sites.query'

/**
 * 插件在登录前就要知道哪些站点能转储视频、怎样认出视频页，所以匿名可读；
 * 这里只下发已打开站点的识别规则，不含任何用户数据。全部关闭时是空列表。
 */
@Controller('video-sites')
@AllowAnonymous()
export class VideoSitesController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  async list(): Promise<ListVideoSitesRes> {
    const sites = await this.queryBus.execute<GetVideoSitesQuery, VideoSiteRule[]>(new GetVideoSitesQuery())
    return { sites }
  }
}
