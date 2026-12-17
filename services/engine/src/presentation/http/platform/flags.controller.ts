import type { FeatureFlags, FeatureFlagsRes } from '@libs/platform-contract'

import { Controller, Get } from '@nestjs/common'
import { QueryBus } from '@nestjs/cqrs'

import { AllowAnonymous } from '@libs/auth-server/nest'

import { GetFeatureFlagsQuery } from '~/application/queries/platform/get-feature-flags.query'

/** 开关在登录前就要用（插件、登录页），所以匿名可读；这里只下发布尔值，不含任何用户数据。 */
@Controller('flags')
@AllowAnonymous()
export class FlagsController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  async list(): Promise<FeatureFlagsRes> {
    const flags = await this.queryBus.execute<GetFeatureFlagsQuery, FeatureFlags>(new GetFeatureFlagsQuery())
    return { flags }
  }
}
