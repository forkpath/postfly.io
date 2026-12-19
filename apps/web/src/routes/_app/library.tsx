import { useCallback } from 'react'
import { createFileRoute } from '@tanstack/react-router'

import { LibraryPage } from '@libs/studio'

const ASSET_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** `?asset=<id>` opens that asset's details: the browser extension links its recent items this way. */
function librarySearch(search: Record<string, unknown>): { asset?: string } {
  return typeof search['asset'] === 'string' && ASSET_ID.test(search['asset']) ? { asset: search['asset'] } : {}
}

export const Route = createFileRoute('/_app/library')({
  validateSearch: librarySearch,
  component: LibraryRoute
})

function LibraryRoute() {
  const { asset } = Route.useSearch()
  const navigate = Route.useNavigate()
  // Once shown, the id leaves the address: closing the details and reloading should not reopen them.
  const opened = useCallback(() => void navigate({ search: {}, replace: true }), [navigate])
  return <LibraryPage openAssetId={asset ?? null} onAssetOpened={opened} />
}
