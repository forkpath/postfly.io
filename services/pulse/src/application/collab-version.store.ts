import { randomUUID } from 'node:crypto'
import type { DocSnapshotKind } from '@libs/asset-contract'
import type { CollabVersionStore } from '@libs/server-collab'

import { DOC_AUTO_SNAPSHOT_KEEP } from '@libs/asset-contract'
import { countWords, docJsonToText, docStateToJson } from '@libs/doc-schema'

import { CollabDocumentRepository } from '~/domain/collab-document.repository'

interface VersionSummary {
  id: string
  organizationId: string
  createdAt: Date
}

/** Saved versions of documents, as the collaboration service keeps and reads them. */
export interface DocVersionSource {
  create(version: {
    id: string
    docId: string
    organizationId: string
    state: Uint8Array
    kind: DocSnapshotKind
    authorId: string | null
    label: string | null
    wordCount: number
    createdAt: Date
  }): Promise<void>
  find(docId: string, id: string): Promise<{ organizationId: string; state: Uint8Array } | null>
  latest(docId: string): Promise<VersionSummary | null>
  prune(docId: string, kind: DocSnapshotKind, keep: number): Promise<number>
}

/**
 * Keeps and reads versions for collaboration sessions. A version is only ever written or read for
 * the organization named in the session, and never written for a document that has been deleted.
 */
export class CollabVersionStoreService implements CollabVersionStore {
  constructor(
    private readonly versions: DocVersionSource,
    private readonly documents: CollabDocumentRepository,
    private readonly now: () => Date = () => new Date(),
    private readonly newId: () => string = randomUUID
  ) {}

  async save(input: {
    docId: string
    organizationId: string
    state: Uint8Array
    kind: DocSnapshotKind
    authorId: string | null
    label: string | null
  }): Promise<{ id: string }> {
    if (!(await this.documents.exists(input))) throw new Error('The document no longer exists')
    const id = this.newId()
    await this.versions.create({
      ...input,
      id,
      wordCount: countWords(docJsonToText(docStateToJson(input.state))),
      createdAt: this.now()
    })
    // Versions kept on the timer are capped; the ones people saved or restored over stay.
    if (input.kind === 'auto') await this.versions.prune(input.docId, 'auto', DOC_AUTO_SNAPSHOT_KEEP)
    return { id }
  }

  async find(input: { docId: string; organizationId: string; id: string }): Promise<Uint8Array | null> {
    const version = await this.versions.find(input.docId, input.id)
    if (!version || version.organizationId !== input.organizationId) return null
    return version.state
  }

  async latestAt(input: { docId: string; organizationId: string }): Promise<Date | null> {
    const latest = await this.versions.latest(input.docId)
    if (!latest || latest.organizationId !== input.organizationId) return null
    return latest.createdAt
  }
}
