import { createFileRoute } from '@tanstack/react-router'

import { DocPage } from '@libs/studio'

// `studio_` keeps this page out of the Studio list's layout: the editor takes the whole content area.
export const Route = createFileRoute('/_app/studio_/$docId')({
  component: DocRoute
})

function DocRoute() {
  const { docId } = Route.useParams()
  return <DocPage docId={docId} />
}
