import { createClient } from '@libs/auth-client-web'
import { Platform } from '@libs/common'

import { appConfig } from '~/config/app'

import { getAuthToken } from './token'

/**
 * The extension has a session of its own, separate from the web's cookie: it signs in by device
 * code (see ./device-sign-in) and sends that session's token with every request. No cookies are
 * sent, so signing out of the web does not sign the extension out, and the other way round.
 */
export const authClient = createClient({
  baseURL: appConfig.apiBaseUrl,
  fetchOptions: {
    credentials: 'omit',
    auth: {
      type: 'Bearer',
      token: async () => (await getAuthToken()) ?? undefined
    },
    headers: {
      'x-client-platform': Platform.EXTENSION
    },
    throw: true
  }
})

/** Makes every `useSession` reader ask the server again, after the token appears or goes away. */
export function refreshSession(): void {
  authClient.$store.notify('$sessionSignal')
}
