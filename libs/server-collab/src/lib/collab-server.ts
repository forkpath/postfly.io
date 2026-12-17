import type { CollabTokenCodec, CollabTokenFailure } from './collab-token'
import type { Configuration, Connection, Extension } from '@hocuspocus/server'
import type { DocRole } from '@libs/asset-contract'

import { Database } from '@hocuspocus/extension-database'
import { Redis } from '@hocuspocus/extension-redis'
import { Hocuspocus } from '@hocuspocus/server'

import { docRoleCanEdit, parseCollabDocumentName } from '@libs/asset-contract'

/** Who is on the other end of a collaboration connection, as their token said. */
export interface CollabContext {
  userId: string
  organizationId: string
  docId: string
  role: DocRole
  /** Epoch milliseconds after which the connection must have shown a fresh token. */
  tokenExpiresAt: number
  /** Set once the server has asked this connection for a fresh token, so it asks only once. */
  tokenRequested?: boolean
}

/** Where document text lives between editing sessions. */
export interface CollabContentStore {
  load(input: { docId: string; organizationId: string }): Promise<Uint8Array | null>
  save(input: { docId: string; organizationId: string; state: Uint8Array }): Promise<void>
}

export interface CollabStoredEvent {
  docId: string
  organizationId: string
  /** The last person whose change is part of this save, when the save came from a person. */
  userId: string | null
}

export interface CollabRedisOptions {
  host: string
  port: number
  password?: string
}

export interface CollabServerOptions {
  tokens: CollabTokenCodec
  store: CollabContentStore
  /** Sync between several server instances. Leave out for a single instance. */
  redis?: CollabRedisOptions
  /** Told after each successful save, for indexing and change events. Failures are logged, not thrown. */
  onStored?: (event: CollabStoredEvent) => void | Promise<void>
  now?: () => Date
  /** Wait this long after the last change before saving. */
  debounceMs?: number
  /** Save at least this often while changes keep coming. */
  maxDebounceMs?: number
  /** Ask for a fresh token when the current one has less than this left. */
  refreshAheadMs?: number
  logError?: (message: string) => void
}

export type CollabRejection = CollabTokenFailure | 'unknown_document' | 'wrong_document'

/** Close code sent when a connection outlives its token without presenting a new one. */
export const COLLAB_TOKEN_EXPIRED_CLOSE = { code: 4401, reason: 'token_expired' } as const

const DEFAULT_DEBOUNCE_MS = 2000
const DEFAULT_MAX_DEBOUNCE_MS = 10_000
const DEFAULT_REFRESH_AHEAD_MS = 60_000

/**
 * Thrown for the expected refusals (stale token, wrong document). It carries no message on purpose:
 * the collaboration server prints a stack trace for hook errors that have one, and a refused token
 * is routine, not something to fill the logs with.
 */
export class CollabAccessRefused extends Error {
  constructor(readonly reason: CollabRejection) {
    super('')
    this.name = 'CollabAccessRefused'
  }
}

function rejection(reason: CollabRejection): CollabAccessRefused {
  return new CollabAccessRefused(reason)
}

/**
 * Checks a token against the document it is being used for. A token only opens the one document
 * of the one organization it was issued for, whatever name the client asks for.
 */
export function authorizeCollabToken(
  tokens: CollabTokenCodec,
  documentName: string,
  token: string,
  now: Date
): CollabContext {
  const target = parseCollabDocumentName(documentName)
  if (!target) throw rejection('unknown_document')
  const result = tokens.verify(token, now)
  if (!result.ok) throw rejection(result.reason)
  const { claims } = result
  if (claims.docId !== target.docId || claims.organizationId !== target.organizationId) {
    throw rejection('wrong_document')
  }
  return {
    userId: claims.userId,
    organizationId: claims.organizationId,
    docId: claims.docId,
    role: claims.role,
    tokenExpiresAt: result.expiresAt.getTime()
  }
}

/** The Hocuspocus settings for Postfly documents: token access, read-only viewers, storage. */
export function collabConfiguration(options: CollabServerOptions): Partial<Configuration<CollabContext>> {
  const now = options.now ?? (() => new Date())
  const logError = options.logError ?? (message => console.error(message))

  const storage = new Database({
    fetch: async ({ documentName }) => {
      const target = parseCollabDocumentName(documentName)
      if (!target) throw rejection('unknown_document')
      return options.store.load(target)
    },
    store: async ({ documentName, state, lastContext }) => {
      const target = parseCollabDocumentName(documentName)
      if (!target) throw rejection('unknown_document')
      await options.store.save({ ...target, state })
      if (!options.onStored) return
      const userId = (lastContext as Partial<CollabContext> | undefined)?.userId ?? null
      try {
        await options.onStored({ ...target, userId })
      } catch (error) {
        logError(`Collaboration save notification failed for ${target.docId}: ${String(error)}`)
      }
    }
  })

  const extensions: Extension[] = [storage]
  if (options.redis) {
    extensions.unshift(
      new Redis({
        host: options.redis.host,
        port: options.redis.port,
        prefix: 'postfly:collab',
        options: options.redis.password ? { password: options.redis.password } : {}
      })
    )
  }

  return {
    name: 'postfly-collab',
    quiet: true,
    debounce: options.debounceMs ?? DEFAULT_DEBOUNCE_MS,
    maxDebounce: options.maxDebounceMs ?? DEFAULT_MAX_DEBOUNCE_MS,
    extensions,

    async onAuthenticate({ token, documentName, connectionConfig }) {
      const context = authorizeCollabToken(options.tokens, documentName, token, now())
      connectionConfig.readOnly = !docRoleCanEdit(context.role)
      return context
    },

    // A fresh token on an open connection. The role can have changed since the last one.
    async onTokenSync({ token, documentName, connection }) {
      const context = authorizeCollabToken(options.tokens, documentName, token, now())
      Object.assign(connection.context as CollabContext, context, { tokenRequested: false })
      connection.readOnly = !docRoleCanEdit(context.role)
      return { ...context, tokenRequested: false }
    }
  }
}

/**
 * Asks connections for a fresh token shortly before theirs runs out and closes the ones that let it
 * lapse. Without this an idle reader would keep receiving changes after losing access.
 */
export function sweepCollabTokens(
  hocuspocus: Pick<Hocuspocus, 'documents'>,
  nowMs: number,
  refreshAheadMs = DEFAULT_REFRESH_AHEAD_MS
): { asked: number; closed: number } {
  let asked = 0
  let closed = 0
  for (const document of hocuspocus.documents.values()) {
    for (const connection of document.getConnections() as Connection<CollabContext>[]) {
      const context = connection.context
      if (typeof context?.tokenExpiresAt !== 'number') continue
      if (context.tokenExpiresAt <= nowMs) {
        connection.close(COLLAB_TOKEN_EXPIRED_CLOSE)
        closed += 1
      } else if (context.tokenExpiresAt - nowMs <= refreshAheadMs && !context.tokenRequested) {
        context.tokenRequested = true
        connection.requestToken()
        asked += 1
      }
    }
  }
  return { asked, closed }
}

export interface CollabServer {
  hocuspocus: Hocuspocus<CollabContext>
  /** Stops the token sweep, saves what is pending and closes every connection. */
  stop(): Promise<void>
}

const SWEEP_INTERVAL_MS = 15_000

/** A collaboration server ready to be handed WebSocket connections by its host. */
export function createCollabServer(options: CollabServerOptions): CollabServer {
  const now = options.now ?? (() => new Date())
  const hocuspocus = new Hocuspocus<CollabContext>(collabConfiguration(options))
  const sweep = setInterval(
    () => sweepCollabTokens(hocuspocus, now().getTime(), options.refreshAheadMs),
    SWEEP_INTERVAL_MS
  )
  sweep.unref()
  return {
    hocuspocus,
    async stop() {
      clearInterval(sweep)
      await hocuspocus.destroy()
    }
  }
}
