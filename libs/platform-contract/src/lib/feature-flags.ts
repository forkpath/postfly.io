/**
 * 功能开关注册表：所有开关及其默认值都在这里声明。
 * 服务端只保存与默认值不同的覆盖值，客户端启动时拉取合并后的结果；
 * 拉取失败或尚未返回时，客户端按这里的默认值运行。
 */
export const FEATURE_FLAGS = {
  /** 浏览器插件在特定站点转储视频的总开关；关着时下面四个站点开关都不生效。 */
  'extension.video-capture': { default: false },
  /** 各站点自己的开关：总开关与站点开关都打开，这个站点才能转储视频。 */
  'extension.video-capture.youtube': { default: false },
  'extension.video-capture.bilibili': { default: false },
  'extension.video-capture.xiaohongshu': { default: false },
  'extension.video-capture.x': { default: false }
} as const satisfies Record<string, { default: boolean }>

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS
export type FeatureFlags = Record<FeatureFlagKey, boolean>

export interface FeatureFlagOverride {
  key: string
  enabled: boolean
}

export interface FeatureFlagsRes {
  flags: FeatureFlags
}

export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[]

export function isFeatureFlagKey(key: string): key is FeatureFlagKey {
  return Object.prototype.hasOwnProperty.call(FEATURE_FLAGS, key)
}

export function defaultFeatureFlags(): FeatureFlags {
  const flags = {} as FeatureFlags
  for (const key of FEATURE_FLAG_KEYS) flags[key] = FEATURE_FLAGS[key].default
  return flags
}

/** 把覆盖值叠加到默认值上；注册表里没有的开关被忽略，避免旧数据泄漏到客户端。 */
export function resolveFeatureFlags(overrides: Iterable<FeatureFlagOverride>): FeatureFlags {
  const flags = defaultFeatureFlags()
  for (const { key, enabled } of overrides) {
    if (isFeatureFlagKey(key)) flags[key] = enabled
  }
  return flags
}

/** 把不可信的响应体收敛成完整的开关表；缺失或类型不对的开关回落到默认值。 */
export function parseFeatureFlags(value: unknown): FeatureFlags {
  const flags = defaultFeatureFlags()
  const source = value && typeof value === 'object' ? (value as { flags?: unknown }).flags : undefined
  if (!source || typeof source !== 'object') return flags
  for (const key of FEATURE_FLAG_KEYS) {
    const enabled = (source as Record<string, unknown>)[key]
    if (typeof enabled === 'boolean') flags[key] = enabled
  }
  return flags
}
