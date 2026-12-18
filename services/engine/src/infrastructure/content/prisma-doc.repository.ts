import type { AssetSnapshot } from '~/domain/content/asset.entity'
import type { DocMemberProfile, DocRecord, DocRepository } from '~/domain/content/content.ports'
import type { DocSnapshot } from '~/domain/content/doc.entity'

import { Injectable } from '@nestjs/common'

import { prisma } from '@libs/pg-dao'

import { toAsset, withTags } from './prisma-asset.repository'

@Injectable()
export class PrismaDocRepository implements DocRepository {
  async create(asset: AssetSnapshot, doc: DocSnapshot): Promise<void> {
    await prisma.$transaction([
      prisma.asset.create({
        data: {
          id: asset.id,
          organizationId: asset.organizationId,
          userId: asset.userId,
          type: asset.type,
          title: asset.title,
          projectId: asset.projectId,
          source: asset.source,
          sourceUrl: asset.sourceUrl,
          sourceTitle: asset.sourceTitle,
          status: asset.status,
          mime: asset.mime,
          sizeBytes: BigInt(asset.sizeBytes),
          createdAt: asset.createdAt,
          updatedAt: asset.updatedAt,
          tags: {
            create: asset.tagIds.map(tagId => ({
              tagId,
              organizationId: asset.organizationId,
              userId: asset.userId
            }))
          }
        }
      }),
      prisma.doc.create({
        data: {
          assetId: doc.id,
          organizationId: doc.organizationId,
          workspaceRole: doc.workspaceRole,
          wordCount: doc.wordCount,
          contentUpdatedAt: doc.contentUpdatedAt,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
          members: {
            create: doc.members.map(member => ({
              organizationId: doc.organizationId,
              userId: member.userId,
              role: member.role,
              createdAt: doc.createdAt,
              updatedAt: doc.createdAt
            }))
          }
        }
      })
    ])
  }

  async find(organizationId: string, id: string): Promise<DocRecord | null> {
    const row = await prisma.doc.findFirst({
      where: { assetId: id, organizationId, asset: { organizationId } },
      include: {
        asset: { include: withTags },
        members: { select: { userId: true, role: true }, orderBy: { createdAt: 'asc' } }
      }
    })
    if (!row) return null
    return {
      asset: toAsset(row.asset),
      doc: {
        id: row.assetId,
        organizationId: row.organizationId,
        workspaceRole: row.workspaceRole,
        wordCount: row.wordCount,
        contentUpdatedAt: row.contentUpdatedAt,
        members: row.members,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt
      }
    }
  }

  async saveAccess(doc: DocSnapshot): Promise<boolean> {
    return prisma.$transaction(async tx => {
      const updated = await tx.doc.updateMany({
        where: { assetId: doc.id, organizationId: doc.organizationId },
        data: { workspaceRole: doc.workspaceRole, updatedAt: doc.updatedAt }
      })
      if (updated.count !== 1) return false
      const keep = doc.members.map(member => member.userId)
      await tx.docMember.deleteMany({
        where: { docId: doc.id, organizationId: doc.organizationId, userId: { notIn: keep } }
      })
      for (const member of doc.members) {
        await tx.docMember.upsert({
          where: { docId_userId: { docId: doc.id, userId: member.userId } },
          create: {
            docId: doc.id,
            organizationId: doc.organizationId,
            userId: member.userId,
            role: member.role,
            createdAt: doc.updatedAt,
            updatedAt: doc.updatedAt
          },
          update: { role: member.role }
        })
      }
      return true
    })
  }

  async profiles(organizationId: string, userIds: string[]): Promise<DocMemberProfile[]> {
    if (userIds.length === 0) return []
    const rows = await prisma.member.findMany({
      where: { organizationId, userId: { in: userIds } },
      select: { user: { select: { id: true, name: true, email: true, image: true } } }
    })
    return rows.map(row => ({
      userId: row.user.id,
      name: row.user.name,
      email: row.user.email,
      image: row.user.image ?? null
    }))
  }
}
