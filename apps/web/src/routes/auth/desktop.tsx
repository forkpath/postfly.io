import { createFileRoute } from '@tanstack/react-router'

import { parseDesktopSignInRequest } from '@libs/auth-contract'
import { DesktopSignInPage } from '@libs/studio'

export const Route = createFileRoute('/auth/desktop')({
  validateSearch: (search: Record<string, unknown>) => ({
    state: search.state as string | undefined,
    code_challenge: search.code_challenge as string | undefined,
    provider: search.provider as string | undefined
  }),
  component: DesktopRoute
})

function DesktopRoute() {
  return <DesktopSignInPage request={parseDesktopSignInRequest(Route.useSearch())} />
}
