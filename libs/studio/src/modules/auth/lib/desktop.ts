import type { DesktopSignInRequest } from '@libs/auth-contract'

import { z } from 'zod'

import { authClient } from '../../../lib/auth/client'

const transferSchema = z.object({ electron_authorization_code: z.string().min(1) })

/**
 * Asks the server for a one-time code that signs the desktop app in as the person signed in here.
 * The code is bound to the attempt: only the app that holds the matching secret can use it.
 */
export async function requestDesktopCode(clientId: string, attempt: DesktopSignInRequest): Promise<string> {
  const answer = await authClient.$fetch('/electron/transfer-user', {
    method: 'POST',
    query: { client_id: clientId, state: attempt.state, code_challenge: attempt.codeChallenge },
    body: {},
    throw: true
  })
  return transferSchema.parse(answer).electron_authorization_code
}
