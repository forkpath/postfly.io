import type { EventEnvelopeV1 } from '@libs/platform-contract'

import { Injectable } from '@nestjs/common'

import { DOC_CHANGED_EVENT, docChangedPayloadSchema } from '@libs/asset-contract'
import { commentThreadIds, countWords, docJsonToText, docStateToJson } from '@libs/doc-schema'
import { DocContentDao } from '@libs/mongo-dao'
import { PrismaService } from '@libs/pg-dao'

import { PlatformHandlerRegistry } from '~/app/platform-handler.registry'

import { PermanentJobError } from './job.error'

export type DocChangedOutcome = 'updated' | 'unchanged' | 'superseded' | 'missing'

/**
 * Follows a saved document: derives its plain text and word count from the stored state. The text
 * is kept beside the state for the search indexer, and the asset's updated_at moves so the
 * indexer picks the document up on its next pass. Comment threads whose marked text is gone are
 * recorded as detached, and attached again if the text comes back (an undo, a restored version).
 * Everything is derived from what is stored now,
 * so handling a message twice, late or out of order ends in the same result.
 */
@Injectable()
export class DocChangedHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contents: DocContentDao,
    registry: PlatformHandlerRegistry
  ) {
    registry.register<unknown>(DOC_CHANGED_EVENT, 1, async envelope => {
      await this.handle(envelope)
    })
  }

  async handle(envelope: EventEnvelopeV1<unknown>, now = new Date()): Promise<DocChangedOutcome> {
    const payload = docChangedPayloadSchema.safeParse(envelope.payload)
    const organizationId = envelope.actor.organizationId
    if (!payload.success || !organizationId) {
      throw new PermanentJobError('invalid_payload', 'doc.changed payload is invalid')
    }
    const { docId } = payload.data

    const stored = await this.contents.load(docId)
    // Deleted since the save, or text of another organization: nothing of this actor's to update.
    if (!stored || stored.organizationId !== organizationId) return 'missing'

    const json = docStateToJson(stored.state)
    const text = docJsonToText(json)
    const wordCount = countWords(text)
    const doc = await this.prisma.doc.findFirst({
      where: { assetId: docId, organizationId },
      select: { wordCount: true }
    })
    if (!doc) return 'missing'
    await this.followCommentAnchors(docId, organizationId, commentThreadIds(json), now)
    if (stored.text === text && doc.wordCount === wordCount) return 'unchanged'

    // A newer save has its own message; writing this older text over it would be wrong.
    if (!(await this.contents.setText({ docId, version: stored.version, text }))) return 'superseded'
    await this.prisma.$transaction([
      this.prisma.doc.updateMany({ where: { assetId: docId, organizationId }, data: { wordCount } }),
      this.prisma.asset.updateMany({ where: { id: docId, organizationId }, data: { updatedAt: now } })
    ])
    return 'updated'
  }

  /**
   * A thread started a moment ago may not have its mark in the stored text yet; it is recorded as
   * detached here and attached again by the save that carries the mark.
   */
  private async followCommentAnchors(
    docId: string,
    organizationId: string,
    anchored: string[],
    now: Date
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.docCommentThread.updateMany({
        where: { docId, organizationId, detachedAt: null, id: { notIn: anchored } },
        data: { detachedAt: now }
      }),
      this.prisma.docCommentThread.updateMany({
        where: { docId, organizationId, detachedAt: { not: null }, id: { in: anchored } },
        data: { detachedAt: null }
      })
    ])
  }
}
