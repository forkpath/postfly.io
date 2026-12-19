import type { VideoSiteRule } from '@libs/asset-contract'
import type { VideoSiteStore } from '~/domain/ports/video-site.port'

import { Injectable } from '@nestjs/common'

import { videoSiteRuleSchema } from '@libs/asset-contract'
import { prisma } from '@libs/pg-dao'

@Injectable()
export class PrismaVideoSiteStore implements VideoSiteStore {
  /** 手工写入的行可能写错：不合规则格式的行当作不存在，站点退回内置规则。 */
  async listRules(): Promise<VideoSiteRule[]> {
    const rows = await prisma.videoSiteRule.findMany({
      select: { site: true, hosts: true, pages: true, player: true }
    })
    return rows.flatMap(row => {
      const rule = videoSiteRuleSchema.safeParse(row)
      return rule.success ? [rule.data] : []
    })
  }
}
