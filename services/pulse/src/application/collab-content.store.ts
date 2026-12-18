import type { CollabContentStore } from '@libs/server-collab'

import { CollabDocumentRepository } from '~/domain/collab-document.repository'

/** The stored text of a document, as the collaboration service reads and writes it. */
export interface DocContentSource {
  load(docId: string): Promise<{ organizationId: string; state: Uint8Array } | null>
  store(input: { docId: string; organizationId: string; state: Uint8Array; now: Date }): Promise<number>
}

/**
 * Loads and saves document text for collaboration sessions. Text is only ever read or written for
 * the organization named in the session, and never written for a document that has been deleted.
 */
export class CollabContentStoreService implements CollabContentStore {
  constructor(
    private readonly contents: DocContentSource,
    private readonly documents: CollabDocumentRepository,
    private readonly now: () => Date = () => new Date()
  ) {}

  async load(input: { docId: string; organizationId: string }): Promise<Uint8Array | null> {
    const stored = await this.contents.load(input.docId)
    if (!stored) return null
    if (stored.organizationId !== input.organizationId) {
      throw new Error('Stored document text belongs to another organization')
    }
    return stored.state
  }

  async save(input: { docId: string; organizationId: string; state: Uint8Array }): Promise<void> {
    const now = this.now()
    const exists = await this.documents.markSaved({ docId: input.docId, organizationId: input.organizationId, at: now })
    if (!exists) return
    await this.contents.store({ ...input, now })
  }
}
