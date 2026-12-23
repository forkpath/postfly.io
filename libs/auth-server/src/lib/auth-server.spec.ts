import { DESKTOP_CLIENT_ID, EXTENSION_CLIENT_ID, isExtensionSession } from '@libs/auth-contract'

import { auth, DESKTOP_CODE_TTL_SECONDS, DEVICE_CLIENT_IDS, deviceSessionUserAgent } from './auth-server'

const requiredPluginIds = [
  'magic-link',
  'email-otp',
  'passkey',
  'two-factor',
  'admin',
  'organization',
  'last-login-method',
  'expo',
  'bearer',
  'device-authorization',
  'electron'
] as const

const requiredApiMethods = [
  'signUpEmail',
  'signInEmail',
  'requestPasswordReset',
  'resetPassword',
  'signInSocial',
  'signInMagicLink',
  'signInEmailOTP',
  'sendVerificationOTP',
  'generatePasskeyRegistrationOptions',
  'verifyPasskeyRegistration',
  'generatePasskeyAuthenticationOptions',
  'verifyPasskeyAuthentication',
  'enableTwoFactor',
  'verifyTOTP',
  'generateBackupCodes',
  'verifyBackupCode',
  'banUser',
  'impersonateUser',
  'createOrganization',
  'createInvitation',
  'setActiveOrganization',
  'getSession',
  'signOut'
] as const

function pluginOptions(id: (typeof requiredPluginIds)[number]): Record<string, unknown> {
  const options = auth.options.plugins?.find(plugin => plugin.id === id)?.options
  return options && typeof options === 'object' ? (options as Record<string, unknown>) : {}
}

describe('auth server', () => {
  it('exposes Better Auth on the governed API path', () => {
    expect(auth.options.basePath).toBe('/api/auth')
    expect(auth.api.getSession).toBeTypeOf('function')
  })

  it('keeps the governed authentication capability matrix enabled', () => {
    expect(auth.options.plugins?.map(plugin => plugin.id)).toEqual(requiredPluginIds)
    expect(Object.keys(auth.options.socialProviders ?? {}).sort()).toEqual(['github', 'google'])

    for (const method of requiredApiMethods) {
      expect(auth.api[method], `auth.api.${method}`).toBeTypeOf('function')
    }
  })

  it('offers no guest sign-in', () => {
    // Every account belongs to a person who signed up; nothing may create a session without one.
    expect(auth.options.plugins?.map(plugin => plugin.id)).not.toContain('anonymous')
    expect(auth.api).not.toHaveProperty('signInAnonymous')
  })

  it('keeps verification email callbacks and session policy configured', () => {
    expect(auth.options.emailAndPassword).toMatchObject({
      enabled: true,
      requireEmailVerification: true
    })
    expect(auth.options.emailAndPassword?.sendResetPassword).toBeTypeOf('function')
    expect(auth.options.emailVerification).toMatchObject({
      sendOnSignUp: true,
      autoSignInAfterVerification: true
    })
    expect(auth.options.emailVerification?.sendVerificationEmail).toBeTypeOf('function')
    expect(auth.options.user?.deleteUser?.sendDeleteAccountVerification).toBeTypeOf('function')
    expect(auth.options.user?.changeEmail?.sendChangeEmailConfirmation).toBeTypeOf('function')
    expect(auth.options.session?.cookieCache).toMatchObject({ enabled: true, maxAge: 300 })
  })

  it('keeps plugin delivery hooks and organization authorization configured', () => {
    expect(pluginOptions('magic-link')['sendMagicLink']).toBeTypeOf('function')
    expect(pluginOptions('email-otp')['sendVerificationOTP']).toBeTypeOf('function')
    expect(pluginOptions('organization')['dynamicAccessControl']).toEqual({ enabled: true })
    expect(pluginOptions('organization')['sendInvitationEmail']).toBeTypeOf('function')
    expect(pluginOptions('last-login-method')['customResolveMethod']).toBeTypeOf('function')
  })

  it('lets only the extension sign in by device code, with short-lived codes', async () => {
    const options = pluginOptions('device-authorization')
    const validateClient = options['validateClient'] as (clientId: string) => boolean
    expect(DEVICE_CLIENT_IDS).toEqual([EXTENSION_CLIENT_ID])
    expect(validateClient(EXTENSION_CLIENT_ID)).toBe(true)
    expect(validateClient('someone-else')).toBe(false)
    expect(options).toMatchObject({ expiresIn: '10m', interval: '2s' })
    expect(auth.api).toHaveProperty('deviceApprove')
  })

  it('hands the desktop app short-lived codes under its own client id and the app cookie prefix', () => {
    expect(DESKTOP_CODE_TTL_SECONDS).toBe(300)
    expect(pluginOptions('electron')).toMatchObject({
      clientID: DESKTOP_CLIENT_ID,
      cookiePrefix: 'postfly',
      codeExpiresIn: 300
    })
    expect(DESKTOP_CLIENT_ID).not.toBe(EXTENSION_CLIENT_ID)
    expect(auth.api).toHaveProperty('electronToken')
    expect(auth.api).toHaveProperty('electronTransferUser')
  })

  it('names a session made by device code as the extension, and leaves other sessions alone', async () => {
    expect(deviceSessionUserAgent('Mozilla/5.0 Chrome/140')).toBe('Postfly Extension (Mozilla/5.0 Chrome/140)')
    expect(deviceSessionUserAgent('  ')).toBe('Postfly Extension')
    expect(deviceSessionUserAgent(null)).toBe('Postfly Extension')
    expect(isExtensionSession(deviceSessionUserAgent(undefined))).toBe(true)

    const before = auth.options.databaseHooks?.session?.create?.before
    const session = { userAgent: 'Mozilla/5.0 Chrome/140' } as Parameters<NonNullable<typeof before>>[0]
    const context = (path: string) => ({ path }) as Parameters<NonNullable<typeof before>>[1]
    await expect(before?.(session, context('/device/token'))).resolves.toEqual({
      data: { userAgent: 'Postfly Extension (Mozilla/5.0 Chrome/140)' }
    })
    await expect(before?.(session, context('/sign-in/email'))).resolves.toBeUndefined()
    await expect(before?.(session, null)).resolves.toBeUndefined()
  })

  it('does not disable Better Auth CSRF or origin checks', () => {
    expect(auth.options.advanced).not.toHaveProperty('disableCSRFCheck', true)
    expect(auth.options.advanced).not.toHaveProperty('disableOriginCheck', true)
    expect(auth.options.trustedOrigins).toEqual(
      expect.arrayContaining(['chrome-extension://', 'moz-extension://', 'postfly://'])
    )
  })
})
