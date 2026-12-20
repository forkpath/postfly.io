import type { BetterAuthPlugin } from 'better-auth'

import { electron } from '@better-auth/electron'
import { expo } from '@better-auth/expo'
import { passkey } from '@better-auth/passkey'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { betterAuth } from 'better-auth/minimal'
import {
  admin,
  anonymous,
  bearer,
  deviceAuthorization,
  emailOTP,
  lastLoginMethod,
  magicLink,
  organization,
  twoFactor
} from 'better-auth/plugins'

import {
  ac,
  AuthProvider,
  DESKTOP_CLIENT_ID,
  EXTENSION_CLIENT_ID,
  EXTENSION_SESSION_LABEL,
  getUrl,
  roles,
  SocialProvider,
  VerificationType
} from '@libs/auth-contract'
import { APP_NAME, APP_SLUG, NodeEnv } from '@libs/common'
import { EmailTemplate } from '@libs/email'
import { sendEmail } from '@libs/email-server'
import { getLocaleFromRequest } from '@libs/i18n'
import { prisma } from '@libs/pg-dao'

import { env } from './env'

/** Clients that may sign in by device code; anything else is refused before a code is made. */
export const DEVICE_CLIENT_IDS: readonly string[] = [EXTENSION_CLIENT_ID]
const DEVICE_CODE_TTL = '10m'
const DEVICE_POLL_INTERVAL = '2s'
const DEVICE_TOKEN_PATH = '/device/token'

/** How a session made by a device code names itself in the list of sessions. */
export function deviceSessionUserAgent(userAgent: string | null | undefined): string {
  const browser = userAgent?.trim()
  return browser ? `${EXTENSION_SESSION_LABEL} (${browser})` : EXTENSION_SESSION_LABEL
}

// Typed as a plain plugin: the endpoint types of this plugin cannot be written into this library's
// declarations (they name a type its dependency does not export), and the endpoints are only ever
// reached over HTTP.
const deviceSignIn: BetterAuthPlugin = deviceAuthorization({
  expiresIn: DEVICE_CODE_TTL,
  interval: DEVICE_POLL_INTERVAL,
  validateClient: clientId => DEVICE_CLIENT_IDS.includes(clientId)
})

/** How long the browser's one-time code for the desktop app stays usable, in seconds. */
export const DESKTOP_CODE_TTL_SECONDS = 300

// The desktop app signs in with Google or GitHub through the system browser: the web page asks for
// a one-time code for the signed-in person, bound to a challenge only that desktop app can answer,
// and the app exchanges it for a session of its own (`/electron/transfer-user`, `/electron/token`).
// Typed as a plain plugin for the same reason as the device plugin above.
const desktopSignIn: BetterAuthPlugin = electron({
  clientID: DESKTOP_CLIENT_ID,
  cookiePrefix: APP_SLUG,
  codeExpiresIn: DESKTOP_CODE_TTL_SECONDS
})

export const auth = betterAuth({
  appName: APP_NAME,
  baseURL: env.BETTER_AUTH_URL || undefined,
  basePath: '/api/auth',
  session: {
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60 // 5 minutes
    }
  },
  user: {
    deleteUser: {
      enabled: true,
      sendDeleteAccountVerification: async ({ user, url }, request) =>
        sendEmail({
          to: user.email,
          template: EmailTemplate.DELETE_ACCOUNT,
          locale: getLocaleFromRequest(request),
          variables: {
            url: getUrl({
              request,
              url,
              type: VerificationType.DELETE_ACCOUNT
            }).toString()
          }
        })
    },
    changeEmail: {
      enabled: true,
      updateEmailWithoutVerification: true,
      sendChangeEmailConfirmation: async ({ user, newEmail, url }, request) =>
        sendEmail({
          to: user.email,
          template: EmailTemplate.CHANGE_EMAIL,
          locale: getLocaleFromRequest(request),
          variables: {
            url: getUrl({
              request,
              url,
              type: VerificationType.CONFIRM_EMAIL
            }).toString(),
            newEmail
          }
        })
    }
  },
  trustedOrigins: [
    'chrome-extension://',
    'moz-extension://', // Firefox 版插件的来源
    'postfly://', // 基于Expo开发的mobile需要使用这个scheme
    ...(env.BETTER_AUTH_URL ? [env.BETTER_AUTH_URL.toString()] : []),
    ...(env.NODE_ENV === NodeEnv.DEVELOPMENT ? ['http://localhost*', 'https://localhost*'] : [])
  ],
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }, request) =>
      sendEmail({
        to: user.email,
        template: EmailTemplate.RESET_PASSWORD,
        locale: getLocaleFromRequest(request),
        variables: {
          url
        }
      })
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }, request) =>
      sendEmail({
        to: user.email,
        template: EmailTemplate.CONFIRM_EMAIL,
        locale: getLocaleFromRequest(request),
        variables: {
          url: getUrl({
            request,
            url,
            type: VerificationType.CONFIRM_EMAIL
          }).toString()
        }
      })
  },
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  databaseHooks: {
    session: {
      create: {
        // The only client that signs in by device code is the extension, so its session says so
        // and the person can tell it apart from their browser's own session before revoking.
        before: async (session, ctx) =>
          ctx?.path === DEVICE_TOKEN_PATH
            ? { data: { ...session, userAgent: deviceSessionUserAgent(session.userAgent) } }
            : undefined
      }
    }
  },
  plugins: [
    magicLink({
      sendMagicLink: async ({ email, url }, ctx) =>
        sendEmail({
          to: email,
          template: EmailTemplate.MAGIC_LINK,
          locale: getLocaleFromRequest(ctx?.request),
          variables: {
            url: getUrl({
              request: ctx?.request,
              url,
              type: VerificationType.MAGIC_LINK
            }).toString()
          }
        })
    }),
    emailOTP({
      sendVerificationOTP: async ({ email, otp }, ctx) =>
        sendEmail({
          to: email,
          template: EmailTemplate.SIGN_IN_OTP,
          locale: getLocaleFromRequest(ctx?.request),
          variables: { otp }
        })
    }),
    passkey(),
    twoFactor(),
    anonymous(),
    admin(),
    organization({
      ac,
      roles,
      dynamicAccessControl: {
        enabled: true
      },
      sendInvitationEmail: async ({ invitation, inviter, organization }, request) => {
        const url = getUrl({
          request
        })
        url.searchParams.set('invitationId', invitation.id)
        url.searchParams.set('email', invitation.email)

        return sendEmail({
          to: invitation.email,
          template: EmailTemplate.ORGANIZATION_INVITATION,
          locale: getLocaleFromRequest(request),
          variables: {
            url: url.toString(),
            inviter: inviter.user.name,
            organization: organization.name
          }
        })
      }
    }),
    lastLoginMethod({
      customResolveMethod: ctx => {
        switch (ctx.path) {
          case '/magic-link/verify':
            return AuthProvider.MAGIC_LINK
          case '/sign-in/email-otp':
            return AuthProvider.EMAIL_OTP
          case '/passkey/verify-authentication':
            return AuthProvider.PASSKEY
          default:
            return null
        }
      }
    }),
    expo(),
    // The browser extension signs in with its own session: it asks for a code, the person approves
    // it on the web, and the extension then sends that session's token with each request. The
    // session is listed and revoked like any other, without signing the person out of the web.
    bearer(),
    deviceSignIn,
    desktopSignIn
  ],
  socialProviders: {
    [SocialProvider.GOOGLE]: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET
    },
    [SocialProvider.GITHUB]: {
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET
    }
  },
  advanced: {
    cookiePrefix: APP_SLUG,
    cookies: {
      state: {
        attributes: {
          sameSite: 'none',
          secure: true
        }
      }
    }
  },
  logger: {
    log: (level, ...args) => {
      const fn =
        level === 'error'
          ? console.error
          : level in console
            ? console[level as 'debug' | 'info' | 'warn' | 'log']
            : console.log
      fn(...args)
    }
  }
})

export type AuthErrorCode = keyof typeof auth.$ERROR_CODES
export type Session = typeof auth.$Infer.Session
export type User = Session['user']
export type Invitation = typeof auth.$Infer.Invitation
export type Organization = typeof auth.$Infer.Organization
export type ActiveOrganization = typeof auth.$Infer.ActiveOrganization
export type Member = typeof auth.$Infer.Member
