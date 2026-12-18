import * as z from 'zod'

import { InvitationStatus, MemberRole, SocialProvider, UserRole } from '@libs/common'

export { InvitationStatus, MemberRole, SocialProvider, UserRole }

export const AuthProvider = {
  ...SocialProvider,
  PASSWORD: 'password',
  MAGIC_LINK: 'magicLink',
  EMAIL_OTP: 'emailOtp',
  ANONYMOUS: 'anonymous',
  PASSKEY: 'passkey'
} as const

export type AuthProvider = (typeof AuthProvider)[keyof typeof AuthProvider]

export const SecondFactor = {
  TOTP: 'totp',
  BACKUP_CODE: 'backupCode'
} as const

export type SecondFactor = (typeof SecondFactor)[keyof typeof SecondFactor]

export const VerificationType = {
  MAGIC_LINK: 'magic-link',
  DELETE_ACCOUNT: 'delete-account',
  CONFIRM_EMAIL: 'confirm-email'
} as const

export type VerificationType = (typeof VerificationType)[keyof typeof VerificationType]

export const authConfigSchema = z.object({
  providers: z.object({
    [AuthProvider.PASSWORD]: z.boolean(),
    [AuthProvider.MAGIC_LINK]: z.boolean(),
    [AuthProvider.EMAIL_OTP]: z.boolean(),
    [AuthProvider.ANONYMOUS]: z.boolean(),
    [AuthProvider.PASSKEY]: z.boolean().optional(),
    oAuth: z.array(z.enum(SocialProvider))
  })
})

export type AuthConfig = z.infer<typeof authConfigSchema>

export interface User {
  id: string
  name: string
  email: string
  emailVerified: boolean
  image?: string | null
  createdAt: Date
  updatedAt: Date
  role?: string | null
  banned?: boolean | null
  banReason?: string | null
  banExpires?: Date | null
  isAnonymous?: boolean | null
  twoFactorEnabled?: boolean | null
}

export interface AuthSessionRecord {
  id: string
  userId: string
  token: string
  expiresAt: Date
  createdAt: Date
  updatedAt: Date
  ipAddress?: string | null
  userAgent?: string | null
  activeOrganizationId?: string | null
  activeTeamId?: string | null
  impersonatedBy?: string | null
}

export interface Session {
  user: User
  session: AuthSessionRecord
}

export interface Organization {
  id: string
  name: string
  slug: string
  logo?: string | null
  metadata?: unknown
  createdAt: Date
}

export interface Member {
  id: string
  userId: string
  organizationId: string
  role: MemberRole
  createdAt: Date
  user: {
    id: string
    name: string
    email: string
    image?: string
  }
}

export interface Invitation {
  id: string
  email: string
  inviterId: string
  organizationId: string
  role: MemberRole
  status: InvitationStatus
  expiresAt: Date
  createdAt: Date
  teamId?: string | null
}

export interface ActiveOrganization extends Organization {
  members: Member[]
  invitations: Invitation[]
}

/** The client id the browser extension names when it signs in by device code. */
export const EXTENSION_CLIENT_ID = 'postfly-extension'

/** The grant type of the device-code token request (RFC 8628). */
export const DEVICE_CODE_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code'

/** The web pages where a person approves a device code; the code is the last path segment. */
export const DEVICE_APPROVAL_PREFIX = '/auth/device/'

/** The web page that approves one device code. */
export function deviceApprovalPath(userCode: string): string {
  return DEVICE_APPROVAL_PREFIX + encodeURIComponent(userCode)
}

/** The start of the user agent of a session the extension signed in with. */
export const EXTENSION_SESSION_LABEL = 'Postfly Extension'

/** True when a listed session belongs to the browser extension. */
export function isExtensionSession(userAgent: string | null | undefined): boolean {
  return userAgent?.startsWith(EXTENSION_SESSION_LABEL) ?? false
}
