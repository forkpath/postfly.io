import type { DocCommentStatus } from '@libs/asset-contract'
import type { DocCommentRecord, DocCommentRepository, DocCommentThreadRecord } from '~/domain/content/content.ports'

import { Injectable } from '@nestjs/common'

import { Prisma, prisma } from '@libs/pg-dao'

const withComments = {
  comments: {
    select: { id: true, authorId: true, body: true, createdAt: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
  }
} satisfies Prisma.DocCommentThreadInclude

type ThreadRow = Prisma.DocCommentThreadGetPayload<{ include: typeof withComments }>

function toThread(row: ThreadRow): DocCommentThreadRecord {
  return {
    id: row.id,
    docId: row.docId,
    organizationId: row.organizationId,
    authorId: row.authorId,
    quote: row.quote,
    status: row.status,
    detachedAt: row.detachedAt,
    comments: row.comments,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  }
}

interface ThreadTarget {
  organizationId: string
  docId: string
  threadId: string
}

/** Every statement names the organization and the document: an id from another organization finds nothing. */
@Injectable()
export class PrismaDocCommentRepository implements DocCommentRepository {
  async list(organizationId: string, docId: string, limit: number): Promise<DocCommentThreadRecord[]> {
    const rows = await prisma.docCommentThread.findMany({
      where: { organizationId, docId },
      include: withComments,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit
    })
    return rows.map(toThread)
  }

  async find(organizationId: string, docId: string, threadId: string): Promise<DocCommentThreadRecord | null> {
    const row = await prisma.docCommentThread.findFirst({
      where: { id: threadId, organizationId, docId },
      include: withComments
    })
    return row ? toThread(row) : null
  }

  async create(thread: DocCommentThreadRecord, limit: number): Promise<'created' | 'duplicate' | 'limit'> {
    const { organizationId, docId } = thread
    try {
      return await prisma.$transaction(async tx => {
        // Serialises thread creation per document so the limit cannot be passed by two requests at once.
        await tx.$queryRaw`
          SELECT 1 FROM "content"."doc"
          WHERE "asset_id" = ${docId} AND "organization_id" = ${organizationId}
          FOR UPDATE`
        if ((await tx.docCommentThread.count({ where: { organizationId, docId } })) >= limit) return 'limit'
        await tx.docCommentThread.create({
          data: {
            id: thread.id,
            docId,
            organizationId,
            authorId: thread.authorId,
            quote: thread.quote,
            status: thread.status,
            createdAt: thread.createdAt,
            updatedAt: thread.updatedAt,
            comments: {
              create: thread.comments.map(comment => ({
                id: comment.id,
                organizationId,
                authorId: comment.authorId,
                body: comment.body,
                createdAt: comment.createdAt,
                updatedAt: comment.createdAt
              }))
            }
          }
        })
        return 'created'
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return 'duplicate'
      throw error
    }
  }

  async addComment(
    target: ThreadTarget,
    comment: DocCommentRecord,
    limit: number
  ): Promise<'added' | 'limit' | 'missing'> {
    return prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "content"."doc_comment_thread"
        WHERE "id" = ${target.threadId} AND "organization_id" = ${target.organizationId} AND "doc_id" = ${target.docId}
        FOR UPDATE`
      if (locked.length === 0) return 'missing'
      if ((await tx.docComment.count({ where: { threadId: target.threadId } })) >= limit) return 'limit'
      await tx.docComment.create({
        data: {
          id: comment.id,
          threadId: target.threadId,
          organizationId: target.organizationId,
          authorId: comment.authorId,
          body: comment.body,
          createdAt: comment.createdAt,
          updatedAt: comment.createdAt
        }
      })
      await tx.docCommentThread.update({ where: { id: target.threadId }, data: { updatedAt: comment.createdAt } })
      return 'added'
    })
  }

  async setStatus(
    target: ThreadTarget,
    change: { status: DocCommentStatus; userId: string; at: Date }
  ): Promise<boolean> {
    const resolved = change.status === 'resolved'
    const { count } = await prisma.docCommentThread.updateMany({
      where: { id: target.threadId, organizationId: target.organizationId, docId: target.docId },
      data: {
        status: change.status,
        resolvedBy: resolved ? change.userId : null,
        resolvedAt: resolved ? change.at : null,
        updatedAt: change.at
      }
    })
    return count > 0
  }

  async remove(target: ThreadTarget): Promise<boolean> {
    const { count } = await prisma.docCommentThread.deleteMany({
      where: { id: target.threadId, organizationId: target.organizationId, docId: target.docId }
    })
    return count > 0
  }
}
