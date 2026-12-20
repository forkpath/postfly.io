/** How a sign-in finished in the system browser ended for the app. */
export type BrowserSignInOutcome = 'signed-in' | 'failed'

export interface BrowserSignInAPI {
  /** Opens the browser on the sign-in page; false when it could not be opened. */
  start(provider: string): Promise<boolean>
  /** Calls back when the browser handed the sign-in over, or it failed. Returns an unsubscribe. */
  onFinished(callback: (outcome: BrowserSignInOutcome) => void): () => void
}

export const browserSignInChannels = {
  start: 'auth:browser-sign-in:start',
  finished: 'auth:browser-sign-in:finished'
} as const
