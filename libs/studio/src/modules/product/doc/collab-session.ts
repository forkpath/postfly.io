import type { CollabToken, DocRole, DocVersionError, DocVersionEvent, DocVersionRequest } from '@libs/asset-contract'

import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import * as Y from 'yjs'

import {
  DOC_COMMENTS_CHANGED,
  docCommentsChangedSchema,
  docRoleCanEdit,
  docVersionEventSchema
} from '@libs/asset-contract'

/** Why a document cannot be opened for collaboration. */
export type CollabDenial = 'forbidden' | 'not_found' | 'rejected'

export interface CollabSessionState {
  /** `offline` covers both no network and a server that cannot be reached; edits are kept locally. */
  connection: 'connecting' | 'online' | 'offline'
  /** True once the document holds everything the server had when the connection was made. */
  synced: boolean
  /** True once the copy kept in this browser has been read, so the document can be shown offline. */
  localReady: boolean
  /** Local changes the server has not confirmed yet. */
  pendingChanges: boolean
  role: DocRole | null
  canEdit: boolean
  user: CollabToken['user'] | null
  denied: CollabDenial | null
}

export interface CollabPersistence {
  whenSynced: Promise<unknown>
  destroy(): unknown
  /** Deletes the copy kept in the browser; called when the person no longer has access. */
  clearData?(): unknown
}

export interface CollabSessionOptions {
  /** The collaboration endpoint, for example wss://app.example.com/collab. */
  endpoint: string
  documentName: string
  /** Asks the server for a fresh token. Throw an error with `status` 403 or 404 when access is gone. */
  fetchToken: () => Promise<CollabToken>
  /** Keeps a copy of the document in the browser so it opens and accepts edits offline. */
  persist?: (name: string, document: Y.Doc) => CollabPersistence | null
  onChange?: (state: CollabSessionState) => void
  /** How many times in a row a stale token is replaced before giving up. */
  maxTokenRetries?: number
  /** How long a version request waits for the server's answer. */
  versionTimeoutMs?: number
  /** Only for tests that run outside a browser. */
  WebSocketPolyfill?: unknown
}

/** `offline`: not sent, there is no connection. `timeout`: sent, but no answer came back in time. */
export type VersionOutcome =
  | { ok: true; snapshotId: string }
  | { ok: false; error: DocVersionError | 'offline' | 'timeout' }
export type VersionChange = Extract<DocVersionEvent, { type: 'version.changed' }>
type VersionAsk = { type: 'version.save'; label?: string } | { type: 'version.restore'; snapshotId: string }

export const VERSION_TIMEOUT_MS = 15_000

export interface CollabSession {
  readonly document: Y.Doc
  readonly provider: HocuspocusProvider
  readonly state: CollabSessionState
  /**
   * Saves a version of the document as it stands on the server, or puts an earlier version back for
   * everyone. Both act on the live document, so they need the connection.
   */
  requestVersion(ask: VersionAsk): Promise<VersionOutcome>
  /** Called whenever anyone, this session included, saves or restores a version. */
  onVersionChange(listener: (change: VersionChange) => void): () => void
  /** Tells everyone in the document that its comments changed, so they read them again. */
  announceComments(): void
  /** Called when anyone, this session included, announced a change to the comments. */
  onCommentsChange(listener: () => void): () => void
  destroy(): void
}

const STALE_TOKEN_REASONS = new Set(['expired', 'token_expired'])

/** Reads "no access" and "no such document" off a failed request; anything else is not a denial. */
export function denialOf(error: unknown): CollabDenial | null {
  const status = (error as { status?: unknown; response?: { status?: unknown } } | null)?.status
  const nested = (error as { response?: { status?: unknown } } | null)?.response?.status
  const code = typeof status === 'number' ? status : typeof nested === 'number' ? nested : null
  if (code === 403) return 'forbidden'
  if (code === 404) return 'not_found'
  return null
}

/**
 * One open document: its Yjs state, the connection that keeps it in sync and the copy kept in the
 * browser. Tokens are short-lived, so the session fetches a new one whenever the server asks or
 * refuses the current one, and only reports the document as denied when the server says access is
 * really gone.
 */
export function createCollabSession(options: CollabSessionOptions): CollabSession {
  const document = new Y.Doc()
  const maxTokenRetries = options.maxTokenRetries ?? 3
  let destroyed = false
  let tokenRetries = 0
  let tokenFailure: 'denied' | 'unreachable' | null = null

  let state: CollabSessionState = {
    connection: 'connecting',
    synced: false,
    localReady: false,
    pendingChanges: false,
    role: null,
    canEdit: false,
    user: null,
    denied: null
  }
  const update = (patch: Partial<CollabSessionState>) => {
    if (destroyed) return
    const next = { ...state, ...patch }
    if ((Object.keys(patch) as (keyof CollabSessionState)[]).every(key => next[key] === state[key])) return
    state = next
    options.onChange?.(state)
  }

  const persistence = options.persist?.(options.documentName, document) ?? null
  if (persistence) void persistence.whenSynced.then(() => update({ localReady: true }))
  else state.localReady = true

  const socket = new HocuspocusProviderWebsocket({
    url: options.endpoint,
    ...(options.WebSocketPolyfill ? { WebSocketPolyfill: options.WebSocketPolyfill } : {})
  })

  const token = async (): Promise<string> => {
    try {
      const issued = await options.fetchToken()
      tokenFailure = null
      update({ role: issued.role, canEdit: docRoleCanEdit(issued.role), user: issued.user })
      return issued.token
    } catch (error) {
      const denial = denialOf(error)
      tokenFailure = denial ? 'denied' : 'unreachable'
      if (denial) {
        update({ denied: denial, canEdit: false })
        // Access is gone, so the copy kept on this device goes too.
        void persistence?.clearData?.()
      }
      throw error
    }
  }

  const versionWaits = new Map<string, (outcome: VersionOutcome) => void>()
  const versionListeners = new Set<(change: VersionChange) => void>()
  const commentListeners = new Set<() => void>()
  let versionRequests = 0
  const onStateless = (payload: string) => {
    let event: DocVersionEvent
    try {
      const message: unknown = JSON.parse(payload)
      if (docCommentsChangedSchema.safeParse(message).success) {
        for (const listener of commentListeners) listener()
        return
      }
      event = docVersionEventSchema.parse(message)
    } catch {
      // Not a version message, or one from a newer server: nothing here understands it.
      return
    }
    if (event.type === 'version.changed') {
      for (const listener of versionListeners) listener(event)
      return
    }
    const settle = versionWaits.get(event.requestId)
    if (!settle) return
    if (event.ok && event.snapshotId) settle({ ok: true, snapshotId: event.snapshotId })
    else settle({ ok: false, error: event.error ?? 'failed' })
  }

  const retryWithFreshToken = (provider: HocuspocusProvider) => {
    if (destroyed || state.denied) return
    if (tokenRetries >= maxTokenRetries) {
      update({ denied: 'rejected', canEdit: false })
      return
    }
    tokenRetries += 1
    void provider.authenticate()
  }

  const provider: HocuspocusProvider = new HocuspocusProvider({
    websocketProvider: socket,
    name: options.documentName,
    document,
    token,
    onStatus: ({ status }) => {
      if (status === 'connected') update({ connection: 'online' })
      else if (status === 'connecting')
        update({ connection: state.connection === 'offline' ? 'offline' : 'connecting' })
      else update({ connection: 'offline', synced: false })
    },
    onAuthenticated: () => {
      tokenRetries = 0
    },
    onSynced: ({ state: synced }) => update({ synced }),
    onStateless: ({ payload }) => onStateless(payload),
    onUnsyncedChanges: ({ number }) => update({ pendingChanges: number > 0 }),
    onAuthenticationFailed: ({ reason }) => {
      update({ synced: false })
      // The token request itself failed: either access is gone (already recorded) or the server
      // could not be reached, in which case the next reconnect asks again.
      if (tokenFailure) return
      if (STALE_TOKEN_REASONS.has(reason)) retryWithFreshToken(provider)
      else update({ denied: 'rejected', canEdit: false })
    },
    // The server ends a document session whose token ran out; signing in again resumes it.
    onClose: ({ event }) => {
      if (STALE_TOKEN_REASONS.has(event.reason)) retryWithFreshToken(provider)
    }
  })
  provider.attach()

  return {
    document,
    provider,
    get state() {
      return state
    },
    requestVersion(ask) {
      if (destroyed || state.connection !== 'online' || !state.synced) {
        return Promise.resolve({ ok: false, error: 'offline' })
      }
      const requestId = `${document.clientID}-${++versionRequests}`
      const request: DocVersionRequest = { ...ask, requestId }
      return new Promise<VersionOutcome>(resolve => {
        const timer = setTimeout(
          () => versionWaits.get(requestId)?.({ ok: false, error: 'timeout' }),
          options.versionTimeoutMs ?? VERSION_TIMEOUT_MS
        )
        versionWaits.set(requestId, outcome => {
          clearTimeout(timer)
          versionWaits.delete(requestId)
          resolve(outcome)
        })
        provider.sendStateless(JSON.stringify(request))
      })
    },
    onVersionChange(listener) {
      versionListeners.add(listener)
      return () => versionListeners.delete(listener)
    },
    announceComments() {
      // Without a connection nobody is listening; they read the comments when they are back.
      if (destroyed || state.connection !== 'online' || !state.synced) return
      provider.sendStateless(JSON.stringify({ type: DOC_COMMENTS_CHANGED }))
    },
    onCommentsChange(listener) {
      commentListeners.add(listener)
      return () => commentListeners.delete(listener)
    },
    destroy() {
      if (destroyed) return
      commentListeners.clear()
      for (const settle of [...versionWaits.values()]) settle({ ok: false, error: 'offline' })
      versionListeners.clear()
      destroyed = true
      provider.destroy()
      socket.destroy()
      void persistence?.destroy()
      document.destroy()
    }
  }
}

/** The collaboration endpoint that sits next to a page served over http(s). */
export function collabEndpointFor(origin: string): string {
  const url = new URL('/collab', origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}
