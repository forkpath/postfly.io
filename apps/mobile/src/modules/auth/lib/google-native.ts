export interface GoogleNativeTokens {
  readonly token: string
  readonly accessToken?: string
}

/** What Android's own Google account sheet came back with. */
export type GoogleNativeResult =
  | { readonly kind: 'tokens'; readonly idToken: GoogleNativeTokens }
  | { readonly kind: 'cancelled' }
  // Not available here, or it failed: sign in through the browser instead.
  | { readonly kind: 'browser'; readonly reason?: unknown }

export interface GoogleNativeDeps {
  readonly isAndroid: boolean
  /** The server's (web) Google client id; the account sheet cannot issue an id token without it. */
  readonly webClientId: string
  readonly hasPlayServices: () => Promise<unknown>
  /** Resolves to `false` when the person closed the sheet. */
  readonly signIn: () => Promise<boolean>
  readonly getTokens: () => Promise<{ idToken?: string | null; accessToken?: string | null }>
}

/**
 * Android can pick the Google account in a system sheet, without a browser. That only works when
 * the build's signing certificate and the web client id are registered with Google; when either is
 * missing the sheet closes with an error after the account is picked. The browser sign-in needs
 * neither, so every failure here falls back to it instead of leaving the person on the login page.
 */
export async function signInWithGoogleNatively(deps: GoogleNativeDeps): Promise<GoogleNativeResult> {
  if (!deps.isAndroid || !deps.webClientId) return { kind: 'browser' }

  try {
    await deps.hasPlayServices()
    if (!(await deps.signIn())) return { kind: 'cancelled' }

    const tokens = await deps.getTokens()
    if (!tokens.idToken) return { kind: 'browser', reason: new Error('Google returned no id token') }

    return { kind: 'tokens', idToken: { token: tokens.idToken, accessToken: tokens.accessToken ?? undefined } }
  } catch (reason) {
    return { kind: 'browser', reason }
  }
}
