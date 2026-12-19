import type { UploadOutcome } from './save-image'

import { UploadPartError } from '@libs/api-client'

const RETRYABLE = new Set([408, 425, 429])

function statusOf(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('status' in error)) return null
  return typeof error.status === 'number' ? error.status : null
}

/**
 * Reads a failed upload: does the person have to sign in, is it worth trying again later, or did
 * the server refuse this file for good. Errors without an HTTP status are connection failures
 * (the API client and `fetch` both report those without one), except a response the client
 * could not make sense of, which a retry would not change.
 */
export function uploadOutcomeOf(error: unknown): Exclude<UploadOutcome, 'saved'> {
  if (error instanceof UploadPartError) {
    return error.status === null || error.status >= 500 || RETRYABLE.has(error.status) ? 'unreachable' : 'rejected'
  }
  const status = statusOf(error)
  if (status === 401) return 'signedOut'
  if (status !== null) return status >= 500 || RETRYABLE.has(status) ? 'unreachable' : 'rejected'
  if (error instanceof Error && error.name === 'ZodError') return 'rejected'
  return 'unreachable'
}

/** The session is gone or was never there; read the same way as the server's own 401. */
export class SignedOutError extends Error {
  readonly status = 401
  constructor() {
    super('The extension is signed out')
    this.name = 'SignedOutError'
  }
}
