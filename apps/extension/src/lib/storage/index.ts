import type { ThemeConfig } from '@libs/ui-core'
import type { PendingSignIn, SignInProblem } from '~/lib/auth/device-sign-in'
import type { CaptureTarget } from '~/lib/capture/target'
import type { VideoSitesCache } from '~/lib/capture/video-sites'
import type { WxtStorageItem } from 'wxt/utils/storage'

import { useEffect, useState } from 'react'

import { storage as browserStorage } from 'wxt/utils/storage'

import { logger } from '@libs/common'

import { appConfig } from '~/config/app'

export const StorageKey = {
  THEME: 'local:theme',
  /** The extension's own session token; absent while signed out. */
  AUTH_TOKEN: 'local:authToken',
  /** A sign-in waiting for approval on the web. */
  SIGN_IN: 'local:signIn',
  /** Why the last sign-in ended without a session. */
  SIGN_IN_PROBLEM: 'local:signInProblem',
  /** The project and tags new captures are filed under, as chosen in the popup. */
  CAPTURE_TARGET: 'local:captureTarget',
  /** The sites the server last said videos can be saved from. */
  VIDEO_SITES: 'local:videoSites'
} as const

export type StorageKey = (typeof StorageKey)[keyof typeof StorageKey]

const storage = {
  [StorageKey.THEME]: browserStorage.defineItem<ThemeConfig>(StorageKey.THEME, {
    fallback: appConfig.theme
  }),
  [StorageKey.AUTH_TOKEN]: browserStorage.defineItem<string | null>(StorageKey.AUTH_TOKEN, { fallback: null }),
  [StorageKey.SIGN_IN]: browserStorage.defineItem<PendingSignIn | null>(StorageKey.SIGN_IN, { fallback: null }),
  [StorageKey.SIGN_IN_PROBLEM]: browserStorage.defineItem<SignInProblem | null>(StorageKey.SIGN_IN_PROBLEM, {
    fallback: null
  }),
  [StorageKey.CAPTURE_TARGET]: browserStorage.defineItem<CaptureTarget | null>(StorageKey.CAPTURE_TARGET, {
    fallback: null
  }),
  [StorageKey.VIDEO_SITES]: browserStorage.defineItem<VideoSitesCache | null>(StorageKey.VIDEO_SITES, {
    fallback: null
  })
} as const

type Value<T extends StorageKey> =
  (typeof storage)[T] extends WxtStorageItem<infer V, Record<string, unknown>> ? V : never

export const getStorage = <K extends StorageKey>(key: K) => {
  return storage[key]
}

export const useStorage = <K extends StorageKey>(key: K) => {
  const item = storage[key] as WxtStorageItem<Value<K>, Record<string, unknown>>
  const [value, setValue] = useState<Value<K> | null>(null)
  // False until the stored value has been read once, so a caller can tell "not read yet" from "empty".
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let disposed = false
    let changed = false
    const unwatch = item.watch(value => {
      changed = true
      setValue(value)
      setReady(true)
    })

    void item
      .getValue()
      .then(value => {
        // A change event may arrive before the initial async read completes.
        // Never replace the newer preference with that stale snapshot.
        if (!disposed && !changed) setValue(value)
        if (!disposed) setReady(true)
      })
      .catch(error => {
        if (!disposed) logger.error('Failed to read extension storage:', error)
      })

    return () => {
      disposed = true
      unwatch()
    }
  }, [item])

  const remove = () => {
    void item.removeValue()
  }

  const set = (value: Value<K>) => {
    void item.setValue(value)
  }

  return { data: value ?? item.fallback, ready, remove, set }
}
