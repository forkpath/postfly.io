import type { ReactNode } from 'react'

import { useTranslation } from '@libs/i18n'
import { Icons } from '@libs/ui-web'

import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardHeader,
  SettingsCardTitle
} from '../../common/components/layout/settings-card'
import { appConfig } from '../../config/app'
import { pathsConfig } from '../../config/paths'
import { Pane } from './pane'

const LINKS = [
  { id: 'website', path: pathsConfig.index },
  { id: 'help', path: '/support/faq' },
  { id: 'contact', path: '/support/contact' }
] as const

/**
 * What Postfly is and where to read more. The web app is always the latest version, so it says
 * that instead of showing a number; the desktop app passes its own version and update check.
 */
export function AboutPane({ version }: { readonly version?: ReactNode }) {
  const { t } = useTranslation(['product'])
  /** Links open the public site in the browser, also from the desktop app, where pages are local files. */
  const site = (path: string) => new URL(path, appConfig.url).toString()

  return (
    <Pane title={t('product:settings.panes.about.title')} description={t('product:settings.panes.about.description')}>
      <SettingsCard>
        <SettingsCardHeader>
          <SettingsCardTitle>{appConfig.name}</SettingsCardTitle>
          <SettingsCardDescription>{t('product:settings.about.tagline')}</SettingsCardDescription>
        </SettingsCardHeader>
        <SettingsCardContent className="pb-6">
          <div data-testid="settings-about-version" className="text-muted-foreground text-sm">
            {version ?? t('product:settings.about.web')}
          </div>
        </SettingsCardContent>
      </SettingsCard>
      <SettingsCard>
        <SettingsCardContent className="pb-6">
          <ul className="divide-border divide-y">
            {LINKS.map(link => (
              <li key={link.id}>
                <a
                  href={site(link.path)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-foreground hover:text-primary focus-visible:ring-ring flex items-center justify-between py-3 text-sm outline-none focus-visible:ring-2"
                >
                  {t(`product:settings.about.${link.id}`)}
                  <Icons.ArrowUpRight className="text-muted-foreground size-4" />
                </a>
              </li>
            ))}
          </ul>
        </SettingsCardContent>
      </SettingsCard>
      <p className="text-muted-foreground text-xs">{`©${new Date().getFullYear()} ${appConfig.name}`}</p>
    </Pane>
  )
}
