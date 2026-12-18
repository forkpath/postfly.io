import { createFileRoute } from '@tanstack/react-router'

import { DeviceApprovalPage } from '@libs/studio'

export const Route = createFileRoute('/auth/device/$userCode')({
  component: DeviceRoute
})

function DeviceRoute() {
  const { userCode } = Route.useParams()

  return <DeviceApprovalPage userCode={userCode} />
}
