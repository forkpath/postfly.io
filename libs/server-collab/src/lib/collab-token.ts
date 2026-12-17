import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto'
import type { DocRole } from '@libs/asset-contract'

import { COLLAB_TOKEN_TTL_SECONDS, DOC_ROLES } from '@libs/asset-contract'

/** What a collaboration token says about its holder. Roles are fixed for the life of the token. */
export interface CollabTokenClaims {
  docId: string
  organizationId: string
  userId: string
  role: DocRole
}

export type CollabTokenFailure = 'malformed' | 'bad_signature' | 'expired'

export type CollabTokenResult =
  | { ok: true; claims: CollabTokenClaims; expiresAt: Date }
  | { ok: false; reason: CollabTokenFailure }

export interface CollabTokenCodec {
  sign(claims: CollabTokenClaims, now: Date): { token: string; expiresAt: Date }
  verify(token: string, now: Date): CollabTokenResult
}

const VERSION = 'v1'
const KEY_INFO = 'postfly/collab-token/v1'
const MAX_TOKEN_LENGTH = 2048

/**
 * Signs and checks collaboration tokens with a key derived from a server secret. Deriving the key
 * keeps a leaked collaboration token from saying anything about the secret it came from, and lets
 * every service that already holds that secret take part without new configuration.
 */
export function createCollabTokenCodec(secret: string): CollabTokenCodec {
  if (secret.length < 16) throw new Error('The collaboration token secret is too short')
  const key = Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), KEY_INFO, 32))
  const mac = (body: string) => createHmac('sha256', key).update(body).digest()

  return {
    sign(claims, now) {
      const expiresAt = new Date(now.getTime() + COLLAB_TOKEN_TTL_SECONDS * 1000)
      const payload = Buffer.from(
        JSON.stringify({
          d: claims.docId,
          o: claims.organizationId,
          u: claims.userId,
          r: claims.role,
          e: Math.floor(expiresAt.getTime() / 1000)
        })
      ).toString('base64url')
      const body = `${VERSION}.${payload}`
      return { token: `${body}.${mac(body).toString('base64url')}`, expiresAt }
    },

    verify(token, now) {
      if (token.length > MAX_TOKEN_LENGTH) return { ok: false, reason: 'malformed' }
      const parts = token.split('.')
      if (parts.length !== 3 || parts[0] !== VERSION) return { ok: false, reason: 'malformed' }
      const [version, payload, signature] = parts as [string, string, string]
      const expected = mac(`${version}.${payload}`)
      const given = Buffer.from(signature, 'base64url')
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return { ok: false, reason: 'bad_signature' }
      }
      const parsed = parsePayload(payload)
      if (!parsed) return { ok: false, reason: 'malformed' }
      if (parsed.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: 'expired' }
      return { ok: true, claims: parsed.claims, expiresAt: parsed.expiresAt }
    }
  }
}

function parsePayload(payload: string): { claims: CollabTokenClaims; expiresAt: Date } | null {
  let data: unknown
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null
  const { d, o, u, r, e } = data as Record<string, unknown>
  if (typeof d !== 'string' || typeof o !== 'string' || typeof u !== 'string' || !d || !o || !u) return null
  if (typeof r !== 'string' || !(DOC_ROLES as readonly string[]).includes(r)) return null
  if (typeof e !== 'number' || !Number.isSafeInteger(e)) return null
  return { claims: { docId: d, organizationId: o, userId: u, role: r as DocRole }, expiresAt: new Date(e * 1000) }
}

/**
 * The secret collaboration tokens are derived from: COLLAB_TOKEN_SECRET when a deployment sets one,
 * otherwise the session secret every service already has.
 */
export function collabTokenSecretFromEnvironment(env: Record<string, string | undefined>): string {
  const secret = env['COLLAB_TOKEN_SECRET'] || env['BETTER_AUTH_SECRET']
  if (!secret) throw new Error('Set BETTER_AUTH_SECRET (or COLLAB_TOKEN_SECRET) to issue collaboration tokens')
  return secret
}
