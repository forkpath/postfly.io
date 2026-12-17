import type { IQueryHandler } from '@nestjs/cqrs'
import type { FeatureFlags } from '@libs/platform-contract'
import type { FeatureFlagStore } from '~/domain/ports/feature-flag.port'

import { Inject } from '@nestjs/common'
import { QueryHandler } from '@nestjs/cqrs'

import { resolveFeatureFlags } from '@libs/platform-contract'

import { FEATURE_FLAG_STORE } from '~/domain/ports/feature-flag.port'

/** 每个客户端启动都会拉取开关，短暂缓存避免每次都查库；改动最迟在这个时间后生效。 */
export const FEATURE_FLAG_CACHE_MS = 15_000

export class GetFeatureFlagsQuery {}

@QueryHandler(GetFeatureFlagsQuery)
export class GetFeatureFlagsHandler implements IQueryHandler<GetFeatureFlagsQuery, FeatureFlags> {
  private cached: { flags: FeatureFlags; expiresAt: number } | undefined

  constructor(
    @Inject(FEATURE_FLAG_STORE)
    private readonly store: FeatureFlagStore
  ) {}

  async execute(): Promise<FeatureFlags> {
    const now = Date.now()
    if (this.cached && this.cached.expiresAt > now) return this.cached.flags

    const flags = resolveFeatureFlags(await this.store.listOverrides())
    this.cached = { flags, expiresAt: now + FEATURE_FLAG_CACHE_MS }
    return flags
  }
}
