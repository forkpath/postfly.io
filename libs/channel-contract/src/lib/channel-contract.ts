/**
 * Platforms, channel accounts, tracked sources, feed items and publications. M0 only fixes the
 * platform vocabulary; account, source and publication schemas arrive in M3.2 and M3.3.
 */
export const PLATFORMS = ['x', 'xiaohongshu', 'youtube', 'bilibili'] as const
export type Platform = (typeof PLATFORMS)[number]

/** api: published through the platform's official API. assisted: a send-to-phone kit the user posts by hand. */
export const PUBLISH_MODES = ['api', 'assisted'] as const
export type PublishMode = (typeof PUBLISH_MODES)[number]

/** First-batch distribution platforms and how v1 publishes to each. */
export const PLATFORM_PUBLISH_MODE: Readonly<Partial<Record<Platform, PublishMode>>> = {
  x: 'api',
  xiaohongshu: 'assisted'
}

export function isPlatform(value: string): value is Platform {
  return (PLATFORMS as readonly string[]).includes(value)
}

export function canPublishTo(platform: Platform): boolean {
  return PLATFORM_PUBLISH_MODE[platform] !== undefined
}
