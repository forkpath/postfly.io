import { Injectable } from '@nestjs/common'

import { DocContentDao, DocSnapshotDao } from '@libs/mongo-dao'

import { DocTextStore, DocVersionRecord } from '~/domain/content/content.ports'

@Injectable()
export class MongoDocTextStore implements DocTextStore {
  constructor(
    private readonly contents: DocContentDao,
    private readonly snapshots: DocSnapshotDao
  ) {}

  async removeAll(assetIds: string[]): Promise<void> {
    await Promise.all([this.contents.removeMany(assetIds), this.snapshots.removeForDocs(assetIds)])
  }

  async seed(input: { docId: string; organizationId: string; state: Uint8Array; now: Date }): Promise<void> {
    await this.contents.store(input)
  }

  async listVersions(organizationId: string, docId: string, limit: number): Promise<DocVersionRecord[]> {
    const versions = await this.snapshots.list(docId, limit)
    // Versions carry their organization; one written for another organization is never listed.
    return versions
      .filter(version => version.organizationId === organizationId)
      .map(({ id, kind, label, authorId, wordCount, createdAt }) => ({
        id,
        kind,
        label,
        authorId,
        wordCount,
        createdAt
      }))
  }
}
