import type { GoogleNativeDeps } from '~/modules/auth/lib/google-native'

import { signInWithGoogleNatively } from '~/modules/auth/lib/google-native'

const deps = (overrides: Partial<GoogleNativeDeps> = {}): GoogleNativeDeps => ({
  isAndroid: true,
  webClientId: 'web-client-id',
  hasPlayServices: jest.fn(async () => true),
  signIn: jest.fn(async () => true),
  getTokens: jest.fn(async () => ({ idToken: 'id-token', accessToken: 'access-token' })),
  ...overrides
})

describe('Google sign-in on Android', () => {
  it('hands the id token from the account sheet to the server', async () => {
    await expect(signInWithGoogleNatively(deps())).resolves.toEqual({
      kind: 'tokens',
      idToken: { token: 'id-token', accessToken: 'access-token' }
    })
  })

  it('does nothing more when the person closes the account sheet', async () => {
    const getTokens = jest.fn()

    await expect(signInWithGoogleNatively(deps({ signIn: async () => false, getTokens }))).resolves.toEqual({
      kind: 'cancelled'
    })
    expect(getTokens).not.toHaveBeenCalled()
  })

  // What a test build did on a real phone: the sheet closed with an error after the account was
  // picked (certificate not registered with Google), and the login page just stayed there.
  it.each([
    ['the account sheet fails', { signIn: jest.fn(async () => Promise.reject(new Error('DEVELOPER_ERROR'))) }],
    ['Play services are missing', { hasPlayServices: jest.fn(async () => Promise.reject(new Error('no play'))) }],
    ['the tokens cannot be read', { getTokens: jest.fn(async () => Promise.reject(new Error('getTokens'))) }],
    ['Google returns no id token', { getTokens: jest.fn(async () => ({ idToken: null })) }]
  ])('signs in through the browser when %s', async (_name, overrides) => {
    const result = await signInWithGoogleNatively(deps(overrides))

    expect(result.kind).toBe('browser')
    expect(result).toHaveProperty('reason')
  })

  it.each([
    ['on iOS', { isAndroid: false }],
    ['without the web client id', { webClientId: '' }]
  ])('skips the account sheet %s', async (_name, overrides) => {
    const all = deps(overrides)

    await expect(signInWithGoogleNatively(all)).resolves.toEqual({ kind: 'browser' })
    expect(all.hasPlayServices).not.toHaveBeenCalled()
    expect(all.signIn).not.toHaveBeenCalled()
  })
})
