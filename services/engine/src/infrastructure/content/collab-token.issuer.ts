import type { CollabTokenIssuer } from '~/domain/content/content.ports'

import { createCollabTokenCodec } from '@libs/server-collab'

/** Issues collaboration tokens the collaboration server can check with the same server secret. */
export function createCollabTokenIssuer(secret: string): CollabTokenIssuer {
  const codec = createCollabTokenCodec(secret)
  return { issue: (claims, now) => codec.sign(claims, now) }
}
