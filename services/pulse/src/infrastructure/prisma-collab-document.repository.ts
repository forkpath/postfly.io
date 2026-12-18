import { Injectable } from '@nestjs/common'

import { PrismaService } from '@libs/pg-dao'

import { CollabDocumentRepository } from '~/domain/collab-document.repository'

@Injectable()
export class PrismaCollabDocumentRepository extends CollabDocumentRepository {
  constructor(private readonly prisma: PrismaService) {
    super()
  }

  async markSaved(input: { docId: string; organizationId: string; at: Date }): Promise<boolean> {
    const result = await this.prisma.doc.updateMany({
      where: { assetId: input.docId, organizationId: input.organizationId },
      data: { contentUpdatedAt: input.at }
    })
    return result.count > 0
  }

  async exists(input: { docId: string; organizationId: string }): Promise<boolean> {
    return (await this.prisma.doc.count({ where: { assetId: input.docId, organizationId: input.organizationId } })) > 0
  }
}
