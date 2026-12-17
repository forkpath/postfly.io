import { createHmac, hkdfSync } from 'node:crypto'

import { COLLAB_TOKEN_TTL_SECONDS } from '@libs/asset-contract'

import { collabTokenSecretFromEnvironment, createCollabTokenCodec } from './collab-token'

const SECRET = 'a-server-secret-long-enough-for-tests'
const claims = { docId: 'doc-1', organizationId: 'org-1', userId: 'user-1', role: 'editor' as const }
const now = new Date('2027-01-20T08:00:00.000Z')

describe('@m1.2 collab token', () => {
  const codec = createCollabTokenCodec(SECRET)

  it('P-2.4 round-trips the claims and expires after five minutes', () => {
    const { token, expiresAt } = codec.sign(claims, now)
    expect(expiresAt.getTime() - now.getTime()).toBe(COLLAB_TOKEN_TTL_SECONDS * 1000)
    expect(codec.verify(token, now)).toEqual({ ok: true, claims, expiresAt })
    const lastSecond = new Date(expiresAt.getTime() - 1)
    expect(codec.verify(token, lastSecond).ok).toBe(true)
    expect(codec.verify(token, expiresAt)).toEqual({ ok: false, reason: 'expired' })
  })

  it('P-2.4 rejects a token whose role or document was changed', () => {
    const { token } = codec.sign({ ...claims, role: 'viewer' }, now)
    const [version, payload, signature] = token.split('.') as [string, string, string]
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')), r: 'owner' })
    ).toString('base64url')
    expect(codec.verify(`${version}.${forged}.${signature}`, now)).toEqual({ ok: false, reason: 'bad_signature' })
  })

  it('rejects tokens signed with another secret', () => {
    const other = createCollabTokenCodec('a-different-secret-of-similar-length')
    expect(codec.verify(other.sign(claims, now).token, now)).toEqual({ ok: false, reason: 'bad_signature' })
  })

  it('rejects anything that is not a token', () => {
    for (const value of ['', 'v1', 'v1.a', 'v2.a.b', 'a.b.c.d', 'x'.repeat(5000)]) {
      expect(codec.verify(value, now)).toEqual({ ok: false, reason: 'malformed' })
    }
  })

  it('rejects a correctly signed token whose content is not a set of claims', () => {
    const key = Buffer.from(hkdfSync('sha256', SECRET, Buffer.alloc(0), 'postfly/collab-token/v1', 32))
    const signed = (content: string) => {
      const body = `v1.${Buffer.from(content).toString('base64url')}`
      return `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`
    }
    const expiry = Math.floor(now.getTime() / 1000) + 60
    const good = { d: 'doc-1', o: 'org-1', u: 'user-1', r: 'viewer', e: expiry }
    expect(codec.verify(signed(JSON.stringify(good)), now).ok).toBe(true)
    for (const content of [
      'not json',
      'null',
      JSON.stringify({ ...good, d: '' }),
      JSON.stringify({ ...good, u: 7 }),
      JSON.stringify({ ...good, r: 'admin' }),
      JSON.stringify({ ...good, e: 'soon' })
    ]) {
      expect(codec.verify(signed(content), now)).toEqual({ ok: false, reason: 'malformed' })
    }
  })

  it('refuses a secret too short to be one', () => {
    expect(() => createCollabTokenCodec('short')).toThrow()
  })

  it('takes its secret from the session secret unless a dedicated one is set', () => {
    expect(collabTokenSecretFromEnvironment({ BETTER_AUTH_SECRET: 'session' })).toBe('session')
    expect(collabTokenSecretFromEnvironment({ BETTER_AUTH_SECRET: 'session', COLLAB_TOKEN_SECRET: 'own' })).toBe('own')
    expect(() => collabTokenSecretFromEnvironment({})).toThrow()
  })
})
