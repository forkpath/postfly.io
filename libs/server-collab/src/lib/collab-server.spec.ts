import { randomUUID } from 'node:crypto'
import type { CollabContentStore, CollabContext, CollabStoredEvent, CollabVersionStore } from './collab-server'
import type { DocRole, DocSnapshotKind, DocVersionEvent } from '@libs/asset-contract'

import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { Server } from '@hocuspocus/server'
import * as Y from 'yjs'

import { collabDocumentName, DOC_AUTO_SNAPSHOT_INTERVAL_MS } from '@libs/asset-contract'

import {
  authorizeCollabToken,
  COLLAB_RESTORE_ORIGIN,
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

interface KeptVersion {
  id: string
  docId: string
  organizationId: string
  text: string
  kind: DocSnapshotKind
  authorId: string | null
  label: string | null
  at: Date
}

const textOf = (state: Uint8Array) => {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, state)
  return doc.getText('t').toString()
}

describe('@m1.2 M1.2-A5 collab server versions', () => {
  let server: Server<CollabContext>
  let store: MemoryStore
  let kept: KeptVersion[]
  let clock: Date
  let failNextSave: boolean
  let origins: unknown[]
  const sockets: HocuspocusProviderWebsocket[] = []
  const providers: HocuspocusProvider[] = []

  const versionStore: CollabVersionStore = {
    async save(input) {
      if (failNextSave) {
        failNextSave = false
        throw new Error('version store is down')
      }
      const id = randomUUID()
      kept.push({ ...input, id, text: textOf(input.state), at: clock })
      return { id }
    },
    async find({ docId, organizationId, id }) {
      const version = kept.find(
        item => item.id === id && item.docId === docId && item.organizationId === organizationId
      )
      if (!version) return null
      const doc = new Y.Doc()
      doc.getText('t').insert(0, version.text)
      return Y.encodeStateAsUpdate(doc)
    },
    async latestAt({ docId }) {
      return kept.filter(item => item.docId === docId).at(-1)?.at ?? null
    }
  }

  beforeEach(async () => {
    store = new MemoryStore()
    kept = []
    clock = new Date('2026-12-18T08:00:00.000Z')
    failNextSave = false
    origins = []
    server = new Server<CollabContext>({
      ...collabConfiguration({
        tokens: codec,
        store,
        now: () => clock,
        debounceMs: 20,
        maxDebounceMs: 100,
        logError: () => undefined,
        versions: {
          store: versionStore,
          // The tests write plain text; the real restore works on the rich-text fragment.
          restore: (live, saved, origin) => {
            live.transact(() => {
              const target = live.getText('t')
              target.delete(0, target.length)
              target.insert(0, textOf(saved))
            }, origin)
          }
        }
      }),
      port: 0,
      stopOnSignals: false,
      async onChange({ transactionOrigin }) {
        origins.push(transactionOrigin)
      }
    })
    await server.listen()
  })

  afterEach(async () => {
    for (const provider of providers.splice(0)) provider.destroy()
    for (const socket of sockets.splice(0)) socket.destroy()
    await server.destroy()
  })

  function join(role: DocRole) {
    const doc = new Y.Doc()
    const events: DocVersionEvent[] = []
    const socket = new HocuspocusProviderWebsocket({ url: server.webSocketURL, WebSocketPolyfill: WebSocket })
    const provider = new HocuspocusProvider({
      websocketProvider: socket,
      name: NAME,
      document: doc,
      // The token is signed at the test's clock so it stays valid when the clock moves on.
      token: () => tokenFor(role, { at: clock }),
      onStateless: ({ payload }) => events.push(JSON.parse(payload) as DocVersionEvent)
    })
    provider.attach()
    sockets.push(socket)
    providers.push(provider)
    const result = (requestId: string) =>
      events.find(event => event.type === 'version.result' && event.requestId === requestId)
    const changes = () => events.filter(event => event.type === 'version.changed')
    const ask = async (request: Record<string, unknown>) => {
      const requestId = randomUUID()
      provider.sendStateless(JSON.stringify({ ...request, requestId }))
      await until(() => result(requestId) !== undefined, `an answer to ${String(request['type'])}`)
      return result(requestId) as Extract<DocVersionEvent, { type: 'version.result' }>
    }
    return { doc, provider, events, changes, ask, text: () => doc.getText('t').toString() }
  }

  it('saves the document as it is now under a name and tells everyone in it', async () => {
    const editor = join('editor')
    const viewer = join('viewer')
    await until(() => editor.provider.isSynced && viewer.provider.isSynced, 'both to sync')
    editor.doc.getText('t').insert(0, 'first draft')
    await until(() => viewer.text() === 'first draft', 'the text to reach the viewer')

    const answer = await editor.ask({ type: 'version.save', label: '  Before the rewrite ' })
    expect(answer).toMatchObject({ ok: true })
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatchObject({
      id: answer.snapshotId,
      docId: DOC,
      organizationId: ORG,
      text: 'first draft',
      kind: 'manual',
      authorId: 'user-editor',
      label: 'Before the rewrite'
    })
    const announced = { type: 'version.changed', change: 'saved', snapshotId: answer.snapshotId, userId: 'user-editor' }
    await until(() => viewer.changes().length === 1 && editor.changes().length === 1, 'both to hear about it')
    expect(viewer.changes()).toEqual([announced])
    expect(editor.changes()).toEqual([announced])
  })

  it('restores a saved version for everyone connected and keeps what it replaced', async () => {
    const editor = join('editor')
    const owner = join('owner')
    await until(() => editor.provider.isSynced && owner.provider.isSynced, 'both to sync')
    editor.doc.getText('t').insert(0, 'first draft')
    const saved = await editor.ask({ type: 'version.save' })
    editor.doc.getText('t').insert(11, ', then a risky rewrite')
    await until(() => owner.text() === 'first draft, then a risky rewrite', 'the rewrite to reach the owner')

    const answer = await owner.ask({ type: 'version.restore', snapshotId: saved.snapshotId })
    expect(answer).toMatchObject({ ok: true, snapshotId: saved.snapshotId })
    await until(() => editor.text() === 'first draft' && owner.text() === 'first draft', 'both to see the old text')

    // The text that was replaced is a version of its own, so the restore can be undone.
    expect(kept.map(version => [version.kind, version.text, version.authorId])).toEqual([
      ['manual', 'first draft', 'user-editor'],
      ['rollback', 'first draft, then a risky rewrite', 'user-owner']
    ])
    expect(origins).toContain(COLLAB_RESTORE_ORIGIN)
    await until(
      () => editor.changes().some(event => event.type === 'version.changed' && event.change === 'restored'),
      'the editor to hear about the restore'
    )
    // The restored text is what gets stored, like any other edit.
    await until(() => store.saved.has(DOC) && textOf(store.saved.get(DOC) as Uint8Array) === 'first draft', 'the save')

    const undone = await editor.ask({ type: 'version.restore', snapshotId: kept[1]?.id })
    expect(undone.ok).toBe(true)
    await until(() => owner.text() === 'first draft, then a risky rewrite', 'the rewrite to come back')
  })

  it('refuses a viewer, an unknown version and a malformed request, and ignores other messages', async () => {
    const editor = join('editor')
    const viewer = join('viewer')
    await until(() => editor.provider.isSynced && viewer.provider.isSynced, 'both to sync')
    editor.doc.getText('t').insert(0, 'text')
    const saved = await editor.ask({ type: 'version.save' })

    expect(await viewer.ask({ type: 'version.save' })).toMatchObject({ ok: false, error: 'read_only' })
    expect(await viewer.ask({ type: 'version.restore', snapshotId: saved.snapshotId })).toMatchObject({
      ok: false,
      error: 'read_only'
    })
    expect(await editor.ask({ type: 'version.restore', snapshotId: randomUUID() })).toMatchObject({
      ok: false,
      error: 'not_found'
    })
    expect(await editor.ask({ type: 'version.restore', snapshotId: 'not-an-id' })).toMatchObject({
      ok: false,
      error: 'invalid'
    })
    expect(await editor.ask({ type: 'version.save', label: 'x'.repeat(200) })).toMatchObject({
      ok: false,
      error: 'invalid'
    })
    expect(await editor.ask({ type: 'version.unknown' })).toMatchObject({ ok: false, error: 'invalid' })

    // Not JSON, or not about versions: no answer and nothing kept.
    editor.provider.sendStateless('not json')
    editor.provider.sendStateless(JSON.stringify({ type: 'something.else', requestId: 'r' }))
    failNextSave = true
    expect(await editor.ask({ type: 'version.save' })).toMatchObject({ ok: false, error: 'failed' })
    expect(kept).toHaveLength(1)
    expect(editor.text()).toBe('text')
    expect(editor.events.filter(event => event.type === 'version.result')).toHaveLength(6)
  })

  it('P-2.4 passes a comments nudge on to everyone in the document, whoever sends it, and nothing else with it', async () => {
    const editor = join('editor')
    const viewer = join('viewer')
    await until(() => editor.provider.isSynced && viewer.provider.isSynced, 'both to sync')
    const nudges = (events: unknown[]) =>
      events.filter(event => (event as { type?: string }).type === 'comments.changed')

    viewer.provider.sendStateless(JSON.stringify({ type: 'comments.changed' }))
    await until(() => nudges(editor.events).length === 1 && nudges(viewer.events).length === 1, 'both to hear it')
    expect(nudges(editor.events)).toEqual([{ type: 'comments.changed' }])

    // 带了别的字段的不转发：这条通道不替客户端传数据。
    editor.provider.sendStateless(JSON.stringify({ type: 'comments.changed', body: 'smuggled' }))
    editor.provider.sendStateless(JSON.stringify({ type: 'comments.changed' }))
    await until(() => nudges(viewer.events).length === 2, 'the second nudge')
    expect(nudges(viewer.events)).toEqual([{ type: 'comments.changed' }, { type: 'comments.changed' }])
    expect(kept).toHaveLength(0)
  })

  it('keeps a version on its own once per interval while saves keep coming', async () => {
    const editor = join('editor')
    await until(() => editor.provider.isSynced, 'the editor to sync')
    const saves = () => [...store.saved.values()].map(textOf)[0]

    // The first save starts the clock; nothing is kept yet.
    editor.doc.getText('t').insert(0, 'a')
    await until(() => saves() === 'a', 'the first save')
    expect(kept).toHaveLength(0)

    clock = new Date(clock.getTime() + DOC_AUTO_SNAPSHOT_INTERVAL_MS - 1000)
    editor.doc.getText('t').insert(1, 'b')
    await until(() => saves() === 'ab', 'a save inside the interval')
    expect(kept).toHaveLength(0)

    clock = new Date(clock.getTime() + 1000)
    editor.doc.getText('t').insert(2, 'c')
    await until(() => kept.length === 1, 'the timed version')
    expect(kept[0]).toMatchObject({ kind: 'auto', authorId: null, label: null, text: 'abc' })
    await until(() => editor.changes().length === 1, 'the editor to hear about it')
    expect(editor.changes()[0]).toEqual({
      type: 'version.changed',
      change: 'saved',
      snapshotId: kept[0]?.id,
      userId: null
    })

    // The next save right after keeps nothing; a named version restarts the interval too.
    editor.doc.getText('t').insert(3, 'd')
    await until(() => saves() === 'abcd', 'the next save')
    clock = new Date(clock.getTime() + DOC_AUTO_SNAPSHOT_INTERVAL_MS - 1000)
    await editor.ask({ type: 'version.save' })
    clock = new Date(clock.getTime() + 2000)
    editor.doc.getText('t').insert(4, 'e')
    await until(() => saves() === 'abcde', 'a save after the named version')
    expect(kept.map(version => version.kind)).toEqual(['auto', 'manual'])

    // Another instance kept one meanwhile: this instance sees it in the store and does not keep a second.
    clock = new Date(clock.getTime() + DOC_AUTO_SNAPSHOT_INTERVAL_MS)
    kept.push({ ...(kept[0] as KeptVersion), id: randomUUID(), at: new Date(clock.getTime() - 1000) })
    editor.doc.getText('t').insert(5, 'f')
    await until(() => saves() === 'abcdef', 'a save after the other instance kept a version')
    expect(kept).toHaveLength(3)
    clock = new Date(clock.getTime() + DOC_AUTO_SNAPSHOT_INTERVAL_MS)
    editor.doc.getText('t').insert(6, 'g')
    await until(() => kept.length === 4, 'the next timed version')
    expect(kept[3]).toMatchObject({ kind: 'auto', text: 'abcdefg' })
  })
})
