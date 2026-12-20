/* 各客户端与下载入口。href 为 null 表示该平台安装包尚未公开发布。 */
export const CLIENT_IDS = ['web', 'desktop', 'mobile', 'extension'] as const
export type ClientId = (typeof CLIENT_IDS)[number]

export type PlatformId = 'web' | 'macos' | 'windows' | 'ios' | 'android' | 'chrome' | 'edge' | 'firefox'

export interface ClientDownload {
  platform: PlatformId
  href: string | null
}

export interface Client {
  id: ClientId
  downloads: readonly ClientDownload[]
}

export const CLIENTS: readonly Client[] = [
  { id: 'web', downloads: [{ platform: 'web', href: '/auth/register' /* 站内注册页 */ }] },
  {
    id: 'desktop',
    downloads: [
      { platform: 'macos', href: null },
      { platform: 'windows', href: null }
    ]
  },
  {
    id: 'mobile',
    downloads: [
      { platform: 'ios', href: null },
      { platform: 'android', href: null }
    ]
  },
  {
    id: 'extension',
    downloads: [
      { platform: 'chrome', href: null },
      { platform: 'edge', href: null },
      { platform: 'firefox', href: null }
    ]
  }
]

export const FEATURE_IDS = ['a', 'b', 'c', 'd'] as const

/* 根据 User-Agent 猜测访客设备，用于在下载页置顶推荐的客户端。 */
export function detectPlatform(userAgent: string): PlatformId {
  const ua = userAgent.toLowerCase()
  if (/iphone|ipad|ipod/.test(ua)) return 'ios'
  if (ua.includes('android')) return 'android'
  if (ua.includes('mac os x') || ua.includes('macintosh')) return 'macos'
  if (ua.includes('windows')) return 'windows'
  return 'web'
}

export function clientForPlatform(platform: PlatformId): ClientId {
  if (platform === 'ios' || platform === 'android') return 'mobile'
  if (platform === 'macos' || platform === 'windows') return 'desktop'
  if (platform === 'web') return 'web'
  return 'extension'
}
