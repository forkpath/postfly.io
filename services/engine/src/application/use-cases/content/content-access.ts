export interface ContentScope {
  /** From the verified session. */
  userId: string
  /** From the request path; only a selector until membership is verified. */
  organizationId: string
}

export type ContentAccessMode = 'read' | 'write'

export interface ContentAccess {
  /** Rejects with ContentError('forbidden') unless the user is a member of the organization. */
  authorize(scope: ContentScope, mode: ContentAccessMode): Promise<void>
}

export const CONTENT_ACCESS = Symbol('ContentAccess')
