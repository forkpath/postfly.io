import { createFileRoute, redirect } from '@tanstack/react-router'

import { settingsAddress } from '@libs/studio'

// Links sent before the account pages became a dialog (email confirmations, payment returns) still
// land: they open the Settings dialog over the app's home (D-069).
export const Route = createFileRoute('/_app/user/$')({
  beforeLoad: ({ params }) => {
    throw redirect({ href: settingsAddress(params._splat) })
  }
})
