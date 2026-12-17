import type { FeatureFlags } from '@libs/platform-contract'

import { parseFeatureFlags } from '@libs/platform-contract'

import { createQueryOptionsFactory } from '../lib/queries/factory'

export const flagKeys = {
  all: ['flags'] as const
} as const

/** 开关变化不频繁：一次启动内视为新鲜，窗口重新获得焦点时不重复拉取。 */
const FLAGS_STALE_MS = 5 * 60_000

export const flagQueries = {
  /** 服务端下发的功能开关表；响应里缺失或类型不对的开关回落到注册表默认值。 */
  all: createQueryOptionsFactory<FeatureFlags>(api => ({
    queryKey: flagKeys.all,
    queryFn: async () => parseFeatureFlags(await api.get<unknown>('/flags')),
    staleTime: FLAGS_STALE_MS,
    retry: 1
  }))
}
