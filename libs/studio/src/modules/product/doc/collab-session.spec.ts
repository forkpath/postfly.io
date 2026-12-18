// @vitest-environment node
import type { CollabSession, CollabSessionState } from './collab-session'
import type { CollabToken, DocRole } from '@libs/asset-contract'

import { Server } from '@hocuspocus/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as Y from 'yjs'

import { collabEndpointFor, createCollabSession } from './collab-session'

const NAME = 'doc:org-1:doc-1'
const USER = { id: 'user-1', name: 'Mina', image: null, color: '#5b8def' }

async function until(check: () => boolean, what: string, timeoutMs = 4000) {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${what}`)
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

describe('@m1.2 collab session', () => {
  let server: Server
  /** What the stand-in server accepts: the token text is the verdict. */
  let accepted: Set<string>
  let sessions: CollabSession[]

  beforeEach(async () => {
    accepted = new Set(['good'])
    sessions = []
    server = new Server({
      quiet: true,
      // listen(0) would fall back to port 80, which only root may bind
      port: 0,
      stopOnSignals: false,
      async onAuthenticate({ token, connectionConfig }) {
        if (token.startsWith('viewer')) connectionConfig.readOnly = true
        else if (!accepted.has(token)) throw Object.assign(new Error(''), { reason: token })
      }
    })
    await server.listen()
  })

  afterEach(async () => {
    for (const session of sessions) session.destroy()
    await server.destroy()
  })

  function issue(token: string, role: DocRole = 'editor'): CollabToken {
    return { token, expiresAt: new Date(Date.now() + 300_000).toISOString(), documentName: NAME, role, user: USER }
  }

  function open(
    fetchToken: () => Promise<CollabToken>,
    extra: Partial<Parameters<typeof createCollabSession>[0]> = {}
  ) {
    const states: CollabSessionState[] = []
    const session = createCollabSession({
      endpoint: server.webSocketURL,
      documentName: NAME,
      fetchToken,
      onChange: state => states.push(state),
      WebSocketPolyfill: WebSocket,
      ...extra
    })
    sessions.push(session)
    return { session, states }
  }

  const text = (session: CollabSession) => session.document.getText('t').toString()

  it('P-2.4 M1.2-A1 syncs two sessions and reports who the token says the person is', async () => {
    const a = open(async () => issue('good', 'owner'))
    const b = open(async () => issue('good'))
    await until(() => a.session.state.synced && b.session.state.synced, 'both to sync')
    expect(a.session.state).toMatchObject({
      connection: 'online',
      role: 'owner',
      canEdit: true,
      user: USER,
      denied: null
    })
    expect(a.session.state.localReady).toBe(true)

    a.session.document.getText('t').insert(0, 'hello')
    await until(() => text(b.session) === 'hello', 'the edit to arrive')
    await until(() => !a.session.state.pendingChanges, 'the edit to be confirmed')
    expect(a.states.some(state => state.pendingChanges)).toBe(true)
  })

  it('P-2.4 opens read-only for a viewer', async () => {
    const { session } = open(async () => issue('viewer', 'viewer'))
    await until(() => session.state.synced, 'the viewer to sync')
    expect(session.state).toMatchObject({ role: 'viewer', canEdit: false, denied: null })
  })

  it('P-2.4 M1.2-A4 replaces a stale token by itself and carries on', async () => {
    const tokens = ['expired', 'good']
    let asked = 0
    const { session } = open(async () => issue(tokens[Math.min(asked++, 1)] as string))
    await until(() => session.state.synced, 'the session to sync with the second token')
    expect(asked).toBe(2)
    expect(session.state.denied).toBeNull()

    // Later the server ends the document session because the token ran out.
    const connection = [...server.hocuspocus.documents.values()].flatMap(document => document.getConnections())[0]
    connection?.close({ code: 4401, reason: 'token_expired' })
    session.document.getText('t').insert(0, 'typed while signed out')
    await until(() => asked === 3 && session.state.synced, 'the session to sign in again')
    const other = open(async () => issue('good'))
    await until(() => text(other.session) === 'typed while signed out', 'the edit made meanwhile to arrive')
  })

  it('P-2.4 gives up after the server keeps refusing fresh tokens', async () => {
    let asked = 0
    const { session } = open(
      async () => {
        asked += 1
        return issue('expired')
      },
      { maxTokenRetries: 2 }
    )
    await until(() => session.state.denied === 'rejected', 'the session to give up')
    expect(asked).toBe(3)
    expect(session.state.canEdit).toBe(false)
  })

  it('P-2.4 reports a refusal that a new token would not fix', async () => {
    const { session } = open(async () => issue('wrong_document'))
    await until(() => session.state.denied === 'rejected', 'the refusal')
  })

  it.each([
    [403, 'forbidden'],
    [404, 'not_found']
  ] as const)('P-2.4 M1.2-A11 reports lost access when the token request answers %i', async (status, denial) => {
    const { session } = open(async () => {
      throw Object.assign(new Error('refused'), { response: { status } })
    })
    await until(() => session.state.denied === denial, 'the denial')
    expect(session.state.canEdit).toBe(false)
  })

  it('P-2.4 M1.2-A11 deletes the copy kept on the device once access is gone', async () => {
    let cleared = 0
    const { session } = open(
      async () => {
        throw Object.assign(new Error('refused'), { status: 403 })
      },
      { persist: () => ({ whenSynced: Promise.resolve(), destroy: () => undefined, clearData: () => (cleared += 1) }) }
    )
    await until(() => session.state.denied === 'forbidden', 'the denial')
    expect(cleared).toBeGreaterThan(0)
  })

  it('P-2.4 M1.2-A2 stays usable offline and syncs what was typed once the server is back', async () => {
    let reachable = false
    const { session } = open(async () => {
      if (!reachable) throw new Error('network down')
      return issue('good')
    })
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(session.state.denied).toBeNull()
    expect(session.state.synced).toBe(false)
    session.document.getText('t').insert(0, 'written offline')

    reachable = true
    // The client retries on its own when the socket reconnects; a dropped socket stands in for that.
    session.provider.configuration.websocketProvider.disconnect()
    await until(() => session.state.connection === 'offline', 'the drop to be noticed')
    void session.provider.configuration.websocketProvider.connect()
    await until(() => session.state.synced, 'the session to sync after reconnecting')
    const other = open(async () => issue('good'))
    await until(() => text(other.session) === 'written offline', 'the offline edit to arrive')
  })

  it('P-2.4 M1.2-A3 reads the browser copy first and releases it when closed', async () => {
    let release!: () => void
    const whenSynced = new Promise<void>(resolve => (release = resolve))
    const destroyed: string[] = []
    const { session } = open(async () => issue('good'), {
      persist: (name, document) => {
        Y.applyUpdate(document, Y.encodeStateAsUpdate(seeded()))
        return { whenSynced, destroy: () => destroyed.push(name) }
      }
    })
    expect(session.state.localReady).toBe(false)
    release()
    await until(() => session.state.localReady, 'the local copy to be read')
    expect(text(session)).toBe('kept in the browser')

    session.destroy()
    session.destroy()
    expect(destroyed).toEqual([NAME])
  })

  function seeded() {
    const document = new Y.Doc()
    document.getText('t').insert(0, 'kept in the browser')
    return document
  }
})

describe('@m1.2 collab endpoint', () => {
  it('P-2.4 sits next to the page, secure when the page is', () => {
    expect(collabEndpointFor('https://app.postfly.io')).toBe('wss://app.postfly.io/collab')
    expect(collabEndpointFor('http://localhost:8080/library')).toBe('ws://localhost:8080/collab')
  })
})
