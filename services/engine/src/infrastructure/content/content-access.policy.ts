import type { ContentAccess, ContentScope } from '~/application/use-cases/content/content-access'

import { Injectable } from '@nestjs/common'

import { prisma } from '@libs/pg-dao'

import { ContentError } from '~/domain/content/content.error'

/**
 * Content belongs to an organization. Every member may read and write it; platform admins get
 * no access through their platform role. Finer roles (owner / editor / viewer) arrive with documents.
 */
@Injectable()
export class ContentAccessPolicy implements ContentAccess {
  async authorize(scope: ContentScope): Promise<void> {
    if (!scope.userId || !scope.organizationId) throw new ContentError('forbidden')
    const member = await prisma.member.findFirst({
      where: { userId: scope.userId, organizationId: scope.organizationId },
      select: { id: true }
    })
    if (!member) throw new ContentError('forbidden')
  }
}
