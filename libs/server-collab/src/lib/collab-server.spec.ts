import type { CollabContentStore, CollabContext, CollabStoredEvent } from './collab-server'
import type { DocRole } from '@libs/asset-contract'

import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { Server } from '@hocuspocus/server'
import * as Y from 'yjs'

import { collabDocumentName } from '@libs/asset-contract'

import {
  authorizeCollabToken,
  COLLAB_TOKEN_EXPIRED_CLOSE,
  collabConfiguration,
  createCollabServer,
  sweepCollabTokens
} from './collab-server'
import { createCollabTokenCodec } from './collab-token'

const codec = createCollabTokenCodec('a-server-secret-long-enough-for-tests')
const ORG = 'org-1'
const DOC = 'doc-1'
const NAME = collabDocumentName(ORG, DOC)

function tokenFor(role: DocRole, overrides: { docId?: string; organizationId?: string; at?: Date } = {}) {
  return codec.sign(
    { docId: overrides.docId ?? DOC, organizationId: overrides.organizationId ?? ORG, userId: `user-${role}`, role },
    overrides.at ?? new Date()
  ).token
}

class MemoryStore implements CollabContentStore {
  readonly saved = new Map<string, Uint8Array>()
  async load({ docId }: { docId: string }) {
    return this.saved.get(docId) ?? null
  }
  async save({ docId, state }: { docId: string; state: Uint8Array }) {
    this.saved.set(docId, state)
  }
}

interface Client {
  provider: HocuspocusProvider
  doc: Y.Doc
  failures: string[]
  closes: string[]
}

async function until(check: () => boolean, what: string, timeoutMs = 4000) {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${what}`)
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

describe('@m1.2 collab server', () => {
  let server: Server<CollabContext>
  let store: MemoryStore
  let stored: CollabStoredEvent[]
  let clients: Client[]
  let clock: () => Date

  beforeEach(async () => {
    store = new MemoryStore()
    stored = []
    clients = []
    clock = () => new Date()
    server = new Server<CollabContext>({
      ...collabConfiguration({
        tokens: codec,
        store,
        now: () => clock(),
        debounceMs: 20,
        maxDebounceMs: 100,
        onStored: event => {
          stored.push(event)
        }
      }),
      // listen(0) would fall back to port 80, which only root may bind
      port: 0,
      stopOnSignals: false
    })
    await server.listen()
  })

  afterEach(async () => {
    for (const client of clients) {
      client.provider.destroy()
      client.provider.configuration.websocketProvider.destroy()
    }
    await server.destroy()
  })

  function connect(token: string | (() => string), name = NAME): Client {
    const doc = new Y.Doc()
    const client: Client = { doc, failures: [], closes: [], provider: undefined as unknown as HocuspocusProvider }
    const socket = new HocuspocusProviderWebsocket({ url: server.webSocketURL, WebSocketPolyfill: WebSocket })
    client.provider = new HocuspocusProvider({
      websocketProvider: socket,
      name,
      document: doc,
      token,
      onAuthenticationFailed: ({ reason }) => client.failures.push(reason),
      onClose: ({ event }) => client.closes.push(event.reason)
    })
    client.provider.attach()
    clients.push(client)
    return client
  }

  const text = (client: Client) => client.doc.getText('t').toString()

  it('P-2.4 syncs edits between two editors and saves them', async () => {
    const a = connect(tokenFor('editor'))
    const b = connect(tokenFor('owner'))
    await until(() => a.provider.isSynced && b.provider.isSynced, 'both to sync')

    a.doc.getText('t').insert(0, 'hello')
    await until(() => text(b) === 'hello', 'the edit to reach the other editor')

    await until(() => store.saved.has(DOC), 'the document to be saved')
    const reloaded = new Y.Doc()
    Y.applyUpdate(reloaded, store.saved.get(DOC) as Uint8Array)
    expect(reloaded.getText('t').toString()).toBe('hello')
    expect(stored.at(-1)).toEqual({ docId: DOC, organizationId: ORG, userId: 'user-editor' })
  })

  it('P-2.4 loads what was saved before', async () => {
    const earlier = new Y.Doc()
    earlier.getText('t').insert(0, 'from last time')
    store.saved.set(DOC, Y.encodeStateAsUpdate(earlier))

    const a = connect(tokenFor('editor'))
    await until(() => text(a) === 'from last time', 'the stored text to load')
  })

  it('P-2.4 lets a viewer read but drops what a viewer writes', async () => {
    const editor = connect(tokenFor('editor'))
    const viewer = connect(tokenFor('viewer'))
    await until(() => editor.provider.isSynced && viewer.provider.isSynced, 'both to sync')

    editor.doc.getText('t').insert(0, 'kept')
    await until(() => text(viewer) === 'kept', 'the viewer to receive the edit')

    viewer.doc.getText('t').insert(0, 'dropped ')
    editor.doc.getText('t').insert(4, '!')
    await until(() => text(viewer).endsWith('kept!'), 'a later edit to arrive')
    expect(text(editor)).toBe('kept!')
    await until(() => store.saved.has(DOC), 'the document to be saved')
    const reloaded = new Y.Doc()
    Y.applyUpdate(reloaded, store.saved.get(DOC) as Uint8Array)
    expect(reloaded.getText('t').toString()).not.toContain('dropped')
  })

  it('P-2.4 refuses an expired token, a forged token and a token for another document', async () => {
    const longAgo = new Date(Date.now() - 10 * 60 * 1000)
    const expired = connect(tokenFor('editor', { at: longAgo }))
    await until(() => expired.failures.length > 0, 'the expired token to be refused')
    expect(expired.failures[0]).toBe('expired')

    const forged = connect(`${tokenFor('editor')}x`)
    await until(() => forged.failures.length > 0, 'the forged token to be refused')
    expect(forged.failures[0]).toBe('bad_signature')

    const otherOrg = connect(tokenFor('editor', { organizationId: 'org-2' }))
    await until(() => otherOrg.failures.length > 0, 'the other organization token to be refused')
    expect(otherOrg.failures[0]).toBe('wrong_document')

    const otherDoc = connect(tokenFor('editor', { docId: 'doc-2' }))
    await until(() => otherDoc.failures.length > 0, 'the other document token to be refused')
    expect(otherDoc.failures[0]).toBe('wrong_document')

    const nameless = connect(tokenFor('editor'), 'not-a-document')
    await until(() => nameless.failures.length > 0, 'the unknown name to be refused')
    expect(nameless.failures[0]).toBe('unknown_document')

    expect(store.saved.size).toBe(0)
  })

  it('P-2.4 asks for a fresh token before expiry and applies a changed role', async () => {
    let role: DocRole = 'editor'
    let issued = 0
    const a = connect(() => {
      issued += 1
      return tokenFor(role)
    })
    const b = connect(tokenFor('editor'))
    await until(() => a.provider.isSynced && b.provider.isSynced, 'both to sync')
    expect(issued).toBe(1)

    // Four and a half minutes later the token has thirty seconds left.
    role = 'viewer'
    const later = Date.now() + 4.5 * 60 * 1000
    clock = () => new Date(later)
    expect(sweepCollabTokens(server.hocuspocus, later).asked).toBe(2)
    expect(sweepCollabTokens(server.hocuspocus, later).asked).toBe(0)
    await until(() => issued === 2, 'the client to send a fresh token')

    await until(() => {
      const connections = [...server.hocuspocus.documents.values()].flatMap(d => d.getConnections())
      return connections.some(c => (c.context as CollabContext).role === 'viewer' && c.readOnly)
    }, 'the new role to apply')

    a.doc.getText('t').insert(0, 'too late')
    b.doc.getText('t').insert(0, 'still fine')
    await until(() => text(a).includes('still fine'), 'the editor change to arrive')
    expect(text(b)).toBe('still fine')
  })

  it('P-2.4 closes a connection whose token ran out and lets it back in with a fresh one', async () => {
    let at = new Date()
    const a = connect(() => tokenFor('editor', { at }))
    const b = connect(() => tokenFor('editor', { at }))
    await until(() => a.provider.isSynced && b.provider.isSynced, 'both to sync')

    const afterExpiry = Date.now() + 6 * 60 * 1000
    clock = () => new Date(afterExpiry)
    at = new Date(afterExpiry)
    expect(sweepCollabTokens(server.hocuspocus, afterExpiry)).toEqual({ asked: 0, closed: 2 })
    await until(() => a.closes.includes('token_expired') && b.closes.includes('token_expired'), 'both to be told')
    expect(a.provider.isAuthenticated).toBe(false)

    // Written while shut out: it stays local until the client signs in again.
    a.doc.getText('t').insert(0, 'written while shut out')
    await a.provider.authenticate()
    await b.provider.authenticate()
    await until(() => text(b) === 'written while shut out', 'the edit to arrive after signing in again')
  })
})

describe('@m1.2 collab access rules', () => {
  const now = new Date('2027-01-20T08:00:00.000Z')

  it('P-2.4 turns a valid token into the connection context', () => {
    const { token, expiresAt } = codec.sign({ docId: DOC, organizationId: ORG, userId: 'u', role: 'viewer' }, now)
    expect(authorizeCollabToken(codec, NAME, token, now)).toEqual({
      userId: 'u',
      organizationId: ORG,
      docId: DOC,
      role: 'viewer',
      tokenExpiresAt: expiresAt.getTime()
    })
  })

  it('P-2.4 reports why a token was refused', () => {
    const { token } = codec.sign({ docId: DOC, organizationId: ORG, userId: 'u', role: 'editor' }, now)
    const reasonOf = (run: () => unknown) => {
      try {
        run()
      } catch (error) {
        return (error as { reason?: string }).reason
      }
      return 'accepted'
    }
    expect(reasonOf(() => authorizeCollabToken(codec, 'doc:org-1', token, now))).toBe('unknown_document')
    expect(reasonOf(() => authorizeCollabToken(codec, NAME, 'nonsense', now))).toBe('malformed')
    expect(reasonOf(() => authorizeCollabToken(codec, collabDocumentName('org-2', DOC), token, now))).toBe(
      'wrong_document'
    )
  })

  it('P-2.4 saves pending changes when the server stops and survives a failing save notification', async () => {
    const store = new MemoryStore()
    const errors: string[] = []
    const collab = createCollabServer({
      tokens: codec,
      store,
      debounceMs: 60_000,
      maxDebounceMs: 60_000,
      onStored: () => {
        throw new Error('queue is down')
      },
      logError: message => errors.push(message)
    })
    const direct = await collab.hocuspocus.openDirectConnection(NAME, {
      userId: 'system',
      organizationId: ORG,
      docId: DOC,
      role: 'owner',
      tokenExpiresAt: Number.MAX_SAFE_INTEGER
    })
    await direct.transact(document => {
      document.getText('t').insert(0, 'written by the server')
    })
    await direct.disconnect()
    await collab.stop()

    const reloaded = new Y.Doc()
    Y.applyUpdate(reloaded, store.saved.get(DOC) as Uint8Array)
    expect(reloaded.getText('t').toString()).toBe('written by the server')
    expect(errors.join('\n')).toContain('queue is down')
    expect(COLLAB_TOKEN_EXPIRED_CLOSE.code).toBe(4401)
  })

  it('P-2.4 sweeps tokens on a timer and reports a failed save notification on the console', async () => {
    vi.useFakeTimers()
    const complaints = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const store = new MemoryStore()
      const collab = createCollabServer({
        tokens: codec,
        store,
        onStored: () => Promise.reject(new Error('queue is down'))
      })
      const direct = await collab.hocuspocus.openDirectConnection(NAME)
      await direct.transact(document => {
        document.getText('t').insert(0, 'x')
      })
      vi.advanceTimersByTime(16_000)
      await direct.disconnect()
      await collab.stop()
      expect(store.saved.has(DOC)).toBe(true)
      expect(complaints.mock.calls.flat().join('\n')).toContain('queue is down')
    } finally {
      complaints.mockRestore()
      vi.useRealTimers()
    }
  })
})
