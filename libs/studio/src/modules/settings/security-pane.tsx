import { useTranslation } from '@libs/i18n'

import { Accounts, EditPassword, Passkeys, Sessions, TwoFactorAuthentication } from '../user/settings'
import { Pane } from './pane'

/**
 * How you sign in and where you are signed in. The desktop app signs in through the browser, so
 * linking a Google or GitHub account and adding a passkey stay on the web (D-069).
 */
export function SecurityPane({ platform }: { readonly platform: 'web' | 'desktop' }) {
  const { t } = useTranslation(['product'])

  return (
    <Pane
      title={t('product:settings.panes.security.title')}
      description={t('product:settings.panes.security.description')}
    >
      <EditPassword />
      <TwoFactorAuthentication />
      {platform === 'web' ? <Passkeys /> : null}
      {platform === 'web' ? <Accounts /> : null}
      <Sessions />
    </Pane>
  )
}
