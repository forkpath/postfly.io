'use client'

import type { FeatureFlagKey, FeatureFlags } from '@libs/platform-contract'

import { useQuery } from '@tanstack/react-query'

import { flagQueries, useApiClient } from '@libs/api-client'
import { defaultFeatureFlags } from '@libs/platform-contract'

const DEFAULTS = defaultFeatureFlags()

/**
 * 服务端下发的功能开关表。产品壳启动时调用一次即完成拉取，之后各处共享缓存；
 * 还没返回或拉取失败时用注册表默认值。
 */
export function useFeatureFlags(): FeatureFlags {
  const api = useApiClient()
  const { data } = useQuery(flagQueries.all(api))
  return data ?? DEFAULTS
}

/** 读取单个功能开关。 */
export function useFeatureFlag(key: FeatureFlagKey): boolean {
  return useFeatureFlags()[key]
}
