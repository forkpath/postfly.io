'use client'

import type { CollabSession, CollabSessionOptions, CollabSessionState } from './collab-session'

import { createContext, useContext, useEffect, useRef, useState } from 'react'

import { IndexeddbPersistence } from 'y-indexeddb'

import { collabEndpointFor, createCollabSession } from './collab-session'

/**
 * Where the collaboration endpoint is. Pages served over http(s) find it next to themselves; an
 * app whose pages do not come from the server (Desktop) provides the address explicitly.
 */
const CollabEndpointContext = createContext<string | null>(null)
export const CollabEndpointProvider = CollabEndpointContext.Provider

export function useCollabEndpoint(): string {
  const provided = useContext(CollabEndpointContext)
  return provided ?? collabEndpointFor(window.location.origin)
}

/** The copy of a document kept in this browser, separate for each signed-in person. */
export function browserPersistence(userId: string): NonNullable<CollabSessionOptions['persist']> {
  return (name, document) => new IndexeddbPersistence(`postfly:${userId}:${name}`, document)
}

export interface UseCollabSession {
  session: CollabSession | null
  state: CollabSessionState | null
}

/**
 * Opens a collaboration session for as long as the component is mounted. The session is created
 * inside the effect: an object made during render would be torn down by the first effect cleanup
 * that development mode runs and stay dead.
 */
export function useCollabSession(
  options: Pick<CollabSessionOptions, 'documentName' | 'fetchToken' | 'persist'> & { endpoint: string }
): UseCollabSession {
  const [current, setCurrent] = useState<UseCollabSession>({ session: null, state: null })
  const latest = useRef(options)
  latest.current = options
  const { endpoint, documentName } = options

  useEffect(() => {
    const session = createCollabSession({
      endpoint,
      documentName,
      fetchToken: () => latest.current.fetchToken(),
      persist: latest.current.persist,
      onChange: state => setCurrent({ session, state })
    })
    setCurrent({ session, state: session.state })
    return () => {
      session.destroy()
      setCurrent({ session: null, state: null })
    }
  }, [endpoint, documentName])

  return current
}
