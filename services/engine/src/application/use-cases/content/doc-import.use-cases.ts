import type { ContentScope } from './content-access'
import type { DocUseCases, DocView } from './doc.use-cases'
import type { DocImportFormat } from '@libs/asset-contract'
import type { ContentEventPublisher, DocImportReader, DocTextStore } from '~/domain/content/content.ports'

import { ContentError } from '~/domain/content/content.error'

export interface DocImportInput {
  format: DocImportFormat
  content: string
  title?: string
  projectId?: string | null
  tagIds?: string[]
}

/**
 * Turns an uploaded Markdown, text or HTML file into a document. The file is read once and not
 * kept: what comes out is an ordinary document, owned by the person who imported it.
 */
export class DocImportUseCases {
  constructor(
    private readonly docs: Pick<DocUseCases, 'create'>,
    private readonly reader: DocImportReader,
    private readonly text: Pick<DocTextStore, 'seed' | 'removeAll'>,
    private readonly events: Pick<ContentEventPublisher, 'docChanged'>,
    private readonly now: () => Date,
    /** Told when search could not be notified; the document exists and is indexed on its next save. */
    private readonly unannounced: (docId: string, error: unknown) => void = () => undefined
  ) {}

  async import(scope: ContentScope, { format, content, ...input }: DocImportInput): Promise<DocView> {
    let state: Uint8Array
    try {
      state = this.reader.read(format, content)
    } catch {
      throw new ContentError('invalid', 'doc_import_unreadable')
    }
    let seeded: string | null = null
    let view: DocView
    try {
      // The text is stored first: a document must never exist without the text it was made from.
      view = await this.docs.create(scope, input, async id => {
        await this.text.seed({ docId: id, organizationId: scope.organizationId, state, now: this.now() })
        seeded = id
      })
    } catch (error) {
      if (seeded) await this.text.removeAll([seeded]).catch(() => undefined)
      throw error
    }
    const docId = view.asset.id
    await this.events
      .docChanged({ ...scope, correlationId: '' }, docId)
      .catch((error: unknown) => this.unannounced(docId, error))
    return view
  }
}
