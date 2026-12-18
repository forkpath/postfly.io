import {
  authConfigSchema,
  AuthProvider,
  DEVICE_APPROVAL_PREFIX,
  deviceApprovalPath,
  EXTENSION_SESSION_LABEL,
  isExtensionSession
} from './auth-contract'

describe('auth contract', () => {
  it('accepts a complete provider configuration', () => {
    expect(
      authConfigSchema.parse({
        providers: {
          password: true,
          magicLink: true,
          emailOtp: true,
          anonymous: false,
          passkey: true,
          oAuth: ['google']
        }
      })
    ).toEqual({
      providers: {
        password: true,
        magicLink: true,
        emailOtp: true,
        anonymous: false,
        passkey: true,
        oAuth: ['google']
      }
    })
  })

  it('exposes password as a transport-neutral provider', () => {
    expect(AuthProvider.PASSWORD).toBe('password')
  })

  it('builds the approval page path for a device code', () => {
    expect(deviceApprovalPath('ABCD2345')).toBe('/auth/device/ABCD2345')
    expect(deviceApprovalPath('A/B C')).toBe('/auth/device/A%2FB%20C')
    expect(deviceApprovalPath('X').startsWith(DEVICE_APPROVAL_PREFIX)).toBe(true)
  })

  it('recognises an extension session by the start of its user agent', () => {
    expect(isExtensionSession(`${EXTENSION_SESSION_LABEL} (Mozilla/5.0)`)).toBe(true)
    expect(isExtensionSession('Mozilla/5.0 Postfly Extension')).toBe(false)
    expect(isExtensionSession('')).toBe(false)
    expect(isExtensionSession(null)).toBe(false)
    expect(isExtensionSession(undefined)).toBe(false)
  })
})
