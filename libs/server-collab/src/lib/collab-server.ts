import type { CollabTokenCodec, CollabTokenFailure } from './collab-token'
import type { Configuration, Connection, Extension } from '@hocuspocus/server'
import type { DocRole, DocSnapshotKind, DocVersionEvent } from '@libs/asset-contract'
import type { Doc as YDoc } from 'yjs'

import { Database } from '@hocuspocus/extension-database'
import { Redis } from '@hocuspocus/extension-redis'
import { Hocuspocus } from '@hocuspocus/server'
import { encodeStateAsUpdate } from 'yjs'

import {
  DOC_AUTO_SNAPSHOT_INTERVAL_MS,
  DOC_COMMENTS_CHANGED,
  docCommentsChangedSchema,
  docRoleCanEdit,
  docVersionRequestSchema,
  parseCollabDocumentName
} from '@libs/asset-contract'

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

/** Where saved versions of a document are kept. */
export interface CollabVersionStore {
  save(input: {
    docId: string
    organizationId: string
    state: Uint8Array
    kind: DocSnapshotKind
    authorId: string | null
    label: string | null
  }): Promise<{ id: string }>
  /** The state of one saved version of this document, or null when it has no such version. */
  find(input: { docId: string; organizationId: string; id: string }): Promise<Uint8Array | null>
  /** When the newest version of this document was saved, or null when it has none. */
  latestAt(input: { docId: string; organizationId: string }): Promise<Date | null>
}

export interface CollabVersionOptions {
  store: CollabVersionStore
  /** Makes the live document read like a saved state, as edits everyone connected receives. */
  restore: (live: YDoc, saved: Uint8Array, origin: unknown) => void
  /** Keep a version on its own this often while changes keep being saved. */
  autoIntervalMs?: number
}

/** Transaction origin of a restore, for anything that observes the live document. */
export const COLLAB_RESTORE_ORIGIN = 'postfly:version-restore'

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
  /** Saved versions and restore. Leave out to run without version history. */
  versions?: CollabVersionOptions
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

  const versions = options.versions
  const autoIntervalMs = versions?.autoIntervalMs ?? DOC_AUTO_SNAPSHOT_INTERVAL_MS
  /** Per open document: when its newest version was saved, or when this instance first saved it. */
  const versionClock = new Map<string, number>()
  const announce = (document: { broadcastStateless(payload: string): void }, event: DocVersionEvent) =>
    document.broadcastStateless(JSON.stringify(event))

  /** Keeps a version on the timer: at most one per interval, and only while saves keep coming. */
  async function keepAutoVersion(
    documentName: string,
    target: { docId: string; organizationId: string },
    state: Uint8Array,
    document: { broadcastStateless(payload: string): void } | undefined
  ): Promise<void> {
    if (!versions) return
    const nowMs = now().getTime()
    let last = versionClock.get(documentName)
    if (last === undefined) {
      last = (await versions.store.latestAt(target))?.getTime() ?? nowMs
      versionClock.set(documentName, last)
    }
    if (nowMs - last < autoIntervalMs) return
    // Another instance, or someone saving by hand, may have kept a version since this one last looked.
    const stored = (await versions.store.latestAt(target))?.getTime()
    if (stored !== undefined && nowMs - stored < autoIntervalMs) {
      versionClock.set(documentName, stored)
      return
    }
    versionClock.set(documentName, nowMs)
    const { id } = await versions.store.save({ ...target, state, kind: 'auto', authorId: null, label: null })
    if (document) announce(document, { type: 'version.changed', change: 'saved', snapshotId: id, userId: null })
  }

  const storage = new Database({
    fetch: async ({ documentName }) => {
      const target = parseCollabDocumentName(documentName)
      if (!target) throw rejection('unknown_document')
      return options.store.load(target)
    },
    store: async ({ documentName, state, lastContext, document }) => {
      const target = parseCollabDocumentName(documentName)
      if (!target) throw rejection('unknown_document')
      await options.store.save({ ...target, state })
      try {
        await keepAutoVersion(documentName, target, state, document)
      } catch (error) {
        logError(`Keeping a version of ${target.docId} failed: ${String(error)}`)
      }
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
    },

    async afterUnloadDocument({ documentName }) {
      versionClock.delete(documentName)
    },

    // Version requests: save the document as it is now, or make it read like a saved version.
    async onStateless({ connection, document, documentName, payload }) {
      let raw: unknown
      try {
        raw = JSON.parse(payload)
      } catch {
        return
      }
      // Comments changed through the API: pass the nudge on so everyone in the document reads them
      // again. It carries no data, so a reader may send it too.
      if (docCommentsChangedSchema.safeParse(raw).success) {
        document.broadcastStateless(JSON.stringify({ type: DOC_COMMENTS_CHANGED }))
        return
      }
      if (!versions) return
      const fields = (typeof raw === 'object' && raw !== null ? raw : {}) as { type?: unknown; requestId?: unknown }
      if (typeof fields.type !== 'string' || !fields.type.startsWith('version.')) return
      const requestId = typeof fields.requestId === 'string' ? fields.requestId.slice(0, 64) : ''
      const reply = (result: {
        ok: boolean
        error?: 'invalid' | 'read_only' | 'not_found' | 'failed'
        snapshotId?: string
      }) =>
        connection.sendStateless(
          JSON.stringify({ type: 'version.result', requestId, ...result } satisfies DocVersionEvent)
        )

      const request = docVersionRequestSchema.safeParse(raw)
      const target = parseCollabDocumentName(documentName)
      if (!request.success || !target) return reply({ ok: false, error: 'invalid' })
      const context = connection.context as CollabContext
      if (connection.readOnly || !docRoleCanEdit(context.role)) return reply({ ok: false, error: 'read_only' })

      try {
        const current = () => encodeStateAsUpdate(document)
        if (request.data.type === 'version.save') {
          const { id } = await versions.store.save({
            ...target,
            state: current(),
            kind: 'manual',
            authorId: context.userId,
            label: request.data.label ?? null
          })
          versionClock.set(documentName, now().getTime())
          reply({ ok: true, snapshotId: id })
          announce(document, { type: 'version.changed', change: 'saved', snapshotId: id, userId: context.userId })
          return
        }
        const saved = await versions.store.find({ ...target, id: request.data.snapshotId })
        if (!saved) return reply({ ok: false, error: 'not_found' })
        // What is about to be replaced is kept first, so a restore can itself be undone.
        await versions.store.save({
          ...target,
          state: current(),
          kind: 'rollback',
          authorId: context.userId,
          label: null
        })
        versions.restore(document, saved, COLLAB_RESTORE_ORIGIN)
        reply({ ok: true, snapshotId: request.data.snapshotId })
        announce(document, {
          type: 'version.changed',
          change: 'restored',
          snapshotId: request.data.snapshotId,
          userId: context.userId
        })
      } catch (error) {
        logError(`Version request on ${target.docId} failed: ${String(error)}`)
        reply({ ok: false, error: 'failed' })
      }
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
