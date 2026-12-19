import { Redirect } from 'expo-router'

import { pathsConfig } from '~/config/paths'
import { authClient } from '~/lib/auth'
import { Spinner } from '~/modules/common/spinner'

export default function Index() {
  const { data, isPending } = authClient.useSession()

  if (isPending) {
    return <Spinner modal={false} />
  }

  if (!data) {
    return <Redirect href={pathsConfig.setup.welcome} />
  }

  // Every signed-in user works inside a workspace; the tabs resolve which one (ProductProvider).
  return <Redirect href={pathsConfig.dashboard.user.index} />
}
