import { ContentError } from './content.error'

/** A trimmed, single-line display name with a length bound; used for asset titles, projects and tags. */
export class ContentName {
  private constructor(readonly value: string) {}

  static create(raw: string, maxLength: number): ContentName {
    const value = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : ''
    if (!value || value.length > maxLength) throw new ContentError('invalid', 'invalid_name')
    return new ContentName(value)
  }
}
