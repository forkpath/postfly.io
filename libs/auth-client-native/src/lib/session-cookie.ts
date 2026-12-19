/**
 * How the app's REST client proves who is signed in. A native app has no browser cookie jar:
 * the Expo plugin keeps the session cookie in SecureStore and adds it to Better Auth requests
 * only. This puts the same cookie, unchanged, on every REST request, so the server sees an
 * ordinary session cookie. While signed out (no cookie) no header is sent.
 *
 * The result is the `auth` option of `@libs/api-client`'s `createClient`.
 */
export function sessionCookieAuth(getCookie: () => Promise<string>) {
  return {
    getAccessToken: async () => (await getCookie()) || undefined,
    headerName: 'Cookie',
    format: (cookie: string) => cookie
  }
}
