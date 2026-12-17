import { createFileRoute } from '@tanstack/react-router'

import { HomePage } from '@libs/studio'

export const Route = createFileRoute('/_app/home')({
  component: HomePage
})
