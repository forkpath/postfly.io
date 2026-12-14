export type ContentErrorCode = 'invalid' | 'not_found' | 'forbidden' | 'conflict'

/** Transport-neutral failure of a content rule; the HTTP filter maps codes to statuses. */
export class ContentError extends Error {
  constructor(
    readonly code: ContentErrorCode,
    readonly reason: string = code
  ) {
    super('Content: ' + reason)
    this.name = 'ContentError'
  }
}
