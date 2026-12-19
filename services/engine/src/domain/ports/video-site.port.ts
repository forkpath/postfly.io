import type { VideoSiteRule } from '@libs/asset-contract'

export const VIDEO_SITE_STORE = Symbol('VIDEO_SITE_STORE')

/** 读取运营侧保存的视频站点识别规则；没有保存的站点用内置规则。 */
export interface VideoSiteStore {
  listRules(): Promise<VideoSiteRule[]>
}
