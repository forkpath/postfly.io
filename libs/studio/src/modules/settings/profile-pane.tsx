import type { User } from '@libs/auth-contract'

import { useTranslation } from '@libs/i18n'

import { authClient } from '../../lib/auth/client'
import { DeleteAccount, EditAvatar, EditEmail, EditName } from '../user/settings'
import { Pane } from './pane'

/** Who you are: photo, name and sign-in email. Deleting the account sits at the very end. */
export function ProfilePane() {
  const { t } = useTranslation(['product'])
  const { data } = authClient.useSession()
  const user = (data as { user?: User } | null | undefined)?.user
  if (!user) return null

  return (
    <Pane
      title={t('product:settings.panes.profile.title')}
      description={t('product:settings.panes.profile.description')}
    >
      <EditAvatar user={{ id: user.id, name: user.name, image: user.image ?? null }} />
      <EditName user={{ name: user.name ?? '' }} />
      <EditEmail user={{ email: user.email, emailVerified: Boolean(user.emailVerified) }} />
      <DeleteAccount />
    </Pane>
  )
}
