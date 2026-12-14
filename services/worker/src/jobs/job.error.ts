/** A failure that another attempt cannot fix (unreadable file, missing asset). The job fails without retries. */
export class PermanentJobError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'PermanentJobError'
  }
}

/** A failure worth retrying (storage hiccup, tool crash); `code` ends up on the job if every attempt fails. */
export class TransientJobError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'TransientJobError'
  }
}

export function jobErrorOf(error: unknown): { code: string; message: string } {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 2000)
  if (error instanceof PermanentJobError || error instanceof TransientJobError) return { code: error.code, message }
  return { code: 'internal_error', message }
}
