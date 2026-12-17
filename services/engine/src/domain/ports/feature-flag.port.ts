import type { FeatureFlagOverride } from '@libs/platform-contract'

export const FEATURE_FLAG_STORE = Symbol('FEATURE_FLAG_STORE')

/** 读取运营侧保存的开关覆盖值。 */
export interface FeatureFlagStore {
  listOverrides(): Promise<FeatureFlagOverride[]>
}
