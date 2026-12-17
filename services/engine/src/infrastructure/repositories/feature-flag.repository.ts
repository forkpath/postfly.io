import type { FeatureFlagOverride } from '@libs/platform-contract'
import type { FeatureFlagStore } from '~/domain/ports/feature-flag.port'

import { Injectable } from '@nestjs/common'

import { prisma } from '@libs/pg-dao'

@Injectable()
export class PrismaFeatureFlagStore implements FeatureFlagStore {
  listOverrides(): Promise<FeatureFlagOverride[]> {
    return prisma.featureFlag.findMany({ select: { key: true, enabled: true } })
  }
}
