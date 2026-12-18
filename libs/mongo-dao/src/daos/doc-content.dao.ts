import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'

import { Model } from 'mongoose'

import { DocContentDoc } from '../schemas/doc-content.schema'

export interface StoredDocContent {
  docId: string
  organizationId: string
  state: Uint8Array
  version: number
  updatedAt: Date
}

@Injectable()
export class DocContentDao {
  constructor(@InjectModel(DocContentDoc.name) private readonly model: Model<DocContentDoc>) {}

  async load(docId: string): Promise<StoredDocContent | null> {
    const row = await this.model.findById(docId).lean().exec()
    if (!row) return null
    return {
      docId: row._id,
      organizationId: row.organizationId,
      state: toBytes(row.state),
      version: row.version,
      updatedAt: row.updatedAt
    }
  }

  /** Replaces the stored state and returns the new save count. */
  async store(input: { docId: string; organizationId: string; state: Uint8Array; now: Date }): Promise<number> {
    const row = await this.model
      .findOneAndUpdate(
        { _id: input.docId },
        {
          $set: { state: Buffer.from(input.state), updatedAt: input.now },
          $setOnInsert: { organizationId: input.organizationId },
          $inc: { version: 1 }
        },
        { upsert: true, new: true, lean: true, projection: { version: 1 } }
      )
      .exec()
    return row?.version ?? 1
  }

  async remove(docId: string): Promise<boolean> {
    const result = await this.model.deleteOne({ _id: docId }).exec()
    return result.deletedCount > 0
  }

  /** Removes the text of several documents at once; ids without stored text are ignored. */
  async removeMany(docIds: string[]): Promise<number> {
    if (docIds.length === 0) return 0
    return (await this.model.deleteMany({ _id: { $in: docIds } }).exec()).deletedCount
  }
}

/** The driver hands binary fields back as a BSON Binary when the query is lean. */
export function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return new Uint8Array(value)
  if (typeof value === 'object' && value !== null && 'buffer' in value) {
    const binary = value as { buffer: Uint8Array; position?: number }
    return new Uint8Array(binary.buffer.subarray(0, binary.position ?? binary.buffer.length))
  }
  throw new TypeError('Stored document state is not binary')
}
