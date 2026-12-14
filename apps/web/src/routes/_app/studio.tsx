import { createFileRoute } from '@tanstack/react-router'

import { ProductEmptyPage } from '@libs/studio'

export const Route = createFileRoute('/_app/studio')({
  component: () => <ProductEmptyPage section="studio" />
})
