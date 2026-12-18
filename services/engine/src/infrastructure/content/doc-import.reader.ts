import type { DocImportFormat } from '@libs/asset-contract'
import type { DocImportReader } from '~/domain/content/content.ports'

import { Injectable } from '@nestjs/common'

import { docJsonToState } from '@libs/doc-schema'
import { importToDocJson } from '@libs/doc-schema/server'

/** Reads files with the one document schema, so imported text is exactly what the editor can hold. */
@Injectable()
export class SchemaDocImportReader implements DocImportReader {
  read(format: DocImportFormat, content: string): Uint8Array {
    return docJsonToState(importToDocJson(format, content))
  }
}
