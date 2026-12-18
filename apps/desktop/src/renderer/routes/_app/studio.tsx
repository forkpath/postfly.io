import { createFileRoute } from '@tanstack/react-router'

import { StudioPage } from '@libs/studio'

export const Route = createFileRoute('/_app/studio')({
  component: StudioPage
})
