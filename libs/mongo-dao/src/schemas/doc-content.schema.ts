import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose'

/**
 * The text of one rich-text document as a Yjs state. The id is the asset id of the document, so a
 * document has exactly one row and reads never need a second lookup.
 */
@Schema({ collection: 'doc_contents', versionKey: false })
export class DocContentDoc {
  @Prop({ type: String, required: true })
  _id!: string

  @Prop({ type: String, required: true, index: true })
  organizationId!: string

  @Prop({ type: Buffer, required: true })
  state!: Buffer

  /** Counts saves; lets readers tell whether the text changed since they last looked. */
  @Prop({ type: Number, required: true, default: 0 })
  version!: number

  @Prop({ type: Date, required: true })
  updatedAt!: Date

  /** The document as plain text, derived from `state` by the worker for search; absent until first derived. */
  @Prop({ type: String })
  text?: string
}

export const DocContentSchema = SchemaFactory.createForClass(DocContentDoc)
