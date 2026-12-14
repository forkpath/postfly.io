import { createFileRoute } from '@tanstack/react-router'

import { LibraryPage } from '@libs/studio'

export const Route = createFileRoute('/_app/library')({
  component: LibraryPage
})
