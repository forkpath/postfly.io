import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose'

export const DOC_SNAPSHOT_KINDS = ['manual', 'auto', 'rollback'] as const
export type DocSnapshotKind = (typeof DOC_SNAPSHOT_KINDS)[number]

/** A saved version of a document: the complete Yjs state at that moment, kept for history and rollback. */
@Schema({ collection: 'doc_snapshots', versionKey: false })
export class DocSnapshotDoc {
  @Prop({ type: String, required: true })
  _id!: string

  @Prop({ type: String, required: true })
  docId!: string

  @Prop({ type: String, required: true })
  organizationId!: string

  @Prop({ type: Buffer, required: true })
  state!: Buffer

  @Prop({ type: String, required: true, enum: DOC_SNAPSHOT_KINDS })
  kind!: DocSnapshotKind

  /** Who saved it; null for the ones taken on a timer. */
  @Prop({ type: String, default: null })
  authorId!: string | null

  @Prop({ type: String, default: null })
  label!: string | null

  @Prop({ type: Number, required: true })
  wordCount!: number

  @Prop({ type: Date, required: true })
  createdAt!: Date
}

export const DocSnapshotSchema = SchemaFactory.createForClass(DocSnapshotDoc)
DocSnapshotSchema.index({ docId: 1, createdAt: -1 })
