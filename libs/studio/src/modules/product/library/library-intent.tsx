import type { ReactNode } from 'react'
import type { LibraryFilter } from './library-state'

import { createContext, useCallback, useContext, useMemo, useState } from 'react'

/** 从 Library 之外（例如 ⌘K）请求 Library 做一件事：打开某个资产，或换成一组筛选。 */
export type LibraryIntent = { kind: 'asset'; assetId: string } | { kind: 'filter'; filter: Partial<LibraryFilter> }

interface LibraryIntentValue {
  intent: LibraryIntent | null
  send: (intent: LibraryIntent) => void
  clear: () => void
}

const noop = () => undefined
// 没有 Provider 时什么都不做：Library 页面单独渲染（测试、嵌入）不需要它。
const LibraryIntentContext = createContext<LibraryIntentValue>({ intent: null, send: noop, clear: noop })

export function LibraryIntentProvider({ children }: { children: ReactNode }) {
  const [intent, setIntent] = useState<LibraryIntent | null>(null)
  const clear = useCallback(() => setIntent(null), [])
  const value = useMemo(() => ({ intent, send: setIntent, clear }), [intent, clear])
  return <LibraryIntentContext.Provider value={value}>{children}</LibraryIntentContext.Provider>
}

/** 请求留到 Library 页面渲染时才被取走，所以可以先发请求再跳转过去。 */
export function useLibraryIntent(): LibraryIntentValue {
  return useContext(LibraryIntentContext)
}
