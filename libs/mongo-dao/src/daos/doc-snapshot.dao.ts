import type { DocSnapshotKind } from '../schemas/doc-snapshot.schema'

import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'

import { Model } from 'mongoose'

import { DocSnapshotDoc } from '../schemas/doc-snapshot.schema'
import { toBytes } from './doc-content.dao'

export interface DocSnapshotSummary {
  id: string
  docId: string
  organizationId: string
  kind: DocSnapshotKind
  authorId: string | null
  label: string | null
  wordCount: number
  createdAt: Date
}

export interface StoredDocSnapshot extends DocSnapshotSummary {
  state: Uint8Array
}

@Injectable()
export class DocSnapshotDao {
  constructor(@InjectModel(DocSnapshotDoc.name) private readonly model: Model<DocSnapshotDoc>) {}

  async create(snapshot: StoredDocSnapshot): Promise<void> {
    await this.model.create({
      _id: snapshot.id,
      docId: snapshot.docId,
      organizationId: snapshot.organizationId,
      state: Buffer.from(snapshot.state),
      kind: snapshot.kind,
      authorId: snapshot.authorId,
      label: snapshot.label,
      wordCount: snapshot.wordCount,
      createdAt: snapshot.createdAt
    })
  }

  /** Newest first, without the states. */
  async list(docId: string, limit: number): Promise<DocSnapshotSummary[]> {
    const rows = await this.model
      .find({ docId }, { state: 0 })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .lean()
      .exec()
    return rows.map(summarize)
  }

  async find(docId: string, id: string): Promise<StoredDocSnapshot | null> {
    const row = await this.model.findOne({ _id: id, docId }).lean().exec()
    return row ? { ...summarize(row), state: toBytes(row.state) } : null
  }

  async latest(docId: string): Promise<DocSnapshotSummary | null> {
    return (await this.list(docId, 1))[0] ?? null
  }

  async removeAll(docId: string): Promise<number> {
    return (await this.model.deleteMany({ docId }).exec()).deletedCount
  }

  /** Removes every saved version of several documents at once. */
  async removeForDocs(docIds: string[]): Promise<number> {
    if (docIds.length === 0) return 0
    return (await this.model.deleteMany({ docId: { $in: docIds } }).exec()).deletedCount
  }
}

function summarize(row: Omit<DocSnapshotDoc, 'state'>): DocSnapshotSummary {
  return {
    id: row._id,
    docId: row.docId,
    organizationId: row.organizationId,
    kind: row.kind,
    authorId: row.authorId,
    label: row.label,
    wordCount: row.wordCount,
    createdAt: row.createdAt
  }
}
