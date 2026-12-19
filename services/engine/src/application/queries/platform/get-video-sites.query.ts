import type { IQueryHandler } from '@nestjs/cqrs'
import type { VideoSiteRule } from '@libs/asset-contract'
import type { FeatureFlagStore } from '~/domain/ports/feature-flag.port'
import type { VideoSiteStore } from '~/domain/ports/video-site.port'

import { Inject, Injectable } from '@nestjs/common'
import { QueryHandler } from '@nestjs/cqrs'

import { enabledVideoSites } from '@libs/asset-contract'
import { resolveFeatureFlags } from '@libs/platform-contract'

import { FEATURE_FLAG_STORE } from '~/domain/ports/feature-flag.port'
import { VIDEO_SITE_STORE } from '~/domain/ports/video-site.port'

/** 插件每次打开页面都可能来问，短暂缓存避免每次都查库；开关与规则的改动最迟在这个时间后生效。 */
export const VIDEO_SITE_CACHE_MS = 15_000

/**
 * 当前允许转储视频的站点及其识别规则：总开关与站点开关都打开才算。
 * 插件拿它决定显示不显示横幅，engine 拿它决定收不收转储请求，两处看到的是同一份。
 */
@Injectable()
export class EnabledVideoSites {
  private cached: { rules: VideoSiteRule[]; expiresAt: number } | undefined

  constructor(
    @Inject(FEATURE_FLAG_STORE) private readonly flags: FeatureFlagStore,
    @Inject(VIDEO_SITE_STORE) private readonly sites: VideoSiteStore
  ) {}

  async rules(): Promise<VideoSiteRule[]> {
    const now = Date.now()
    if (this.cached && this.cached.expiresAt > now) return this.cached.rules

    const flags = resolveFeatureFlags(await this.flags.listOverrides())
    // 全部关着时（默认状态）不必读规则表。
    const rules = enabledVideoSites(flags, []).length > 0 ? enabledVideoSites(flags, await this.sites.listRules()) : []
    this.cached = { rules, expiresAt: now + VIDEO_SITE_CACHE_MS }
    return rules
  }
}

export class GetVideoSitesQuery {}

@QueryHandler(GetVideoSitesQuery)
export class GetVideoSitesHandler implements IQueryHandler<GetVideoSitesQuery, VideoSiteRule[]> {
  constructor(@Inject(EnabledVideoSites) private readonly enabled: EnabledVideoSites) {}

  execute(): Promise<VideoSiteRule[]> {
    return this.enabled.rules()
  }
}
