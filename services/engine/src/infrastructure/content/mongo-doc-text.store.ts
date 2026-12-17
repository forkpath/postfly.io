import { Injectable } from '@nestjs/common'

import { DocContentDao, DocSnapshotDao } from '@libs/mongo-dao'

import { DocTextStore } from '~/domain/content/content.ports'

@Injectable()
export class MongoDocTextStore implements DocTextStore {
  constructor(
    private readonly contents: DocContentDao,
    private readonly snapshots: DocSnapshotDao
  ) {}

  async removeAll(assetIds: string[]): Promise<void> {
    await Promise.all([this.contents.removeMany(assetIds), this.snapshots.removeForDocs(assetIds)])
  }
}
