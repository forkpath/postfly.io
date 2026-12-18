import type { SignInStore } from './device-sign-in'

import { getStorage, StorageKey } from '~/lib/storage'

const token = getStorage(StorageKey.AUTH_TOKEN)

/** The extension's session token, or null while signed out. */
export const getAuthToken = (): Promise<string | null> => token.getValue()

/** Forgets the session on this browser. The server side is ended by signing out or by revoking it on the web. */
export const clearAuthToken = (): Promise<void> => token.setValue(null)

/** The sign-in state kept in extension storage, shared by the popup and the background worker. */
export const signInStore: SignInStore = {
  getPending: () => getStorage(StorageKey.SIGN_IN).getValue(),
  setPending: pending => getStorage(StorageKey.SIGN_IN).setValue(pending),
  setToken: value => token.setValue(value),
  setProblem: problem => getStorage(StorageKey.SIGN_IN_PROBLEM).setValue(problem)
}
