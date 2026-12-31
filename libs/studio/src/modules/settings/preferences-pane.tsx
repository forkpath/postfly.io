import type { ThemeMode } from '@libs/ui-core'

import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Icons } from '@libs/ui-web'

import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardHeader,
  SettingsCardTitle
} from '../../common/components/layout/settings-card'
import { useTheme } from '../../lib/privider/theme'
import { LanguageSwitcher } from '../user/settings'
import { Pane } from './pane'

const MODES: ReadonlyArray<{ readonly mode: ThemeMode; readonly icon: React.ReactNode }> = [
  { mode: 'light', icon: <Icons.Sun /> },
  { mode: 'dark', icon: <Icons.Moon /> },
  { mode: 'system', icon: <Icons.MonitorSmartphone /> }
]

/** How Postfly looks and which language it speaks, kept on this device. */
export function PreferencesPane() {
  const { t } = useTranslation(['product'])
  const { mode, setMode } = useTheme()

  return (
    <Pane
      title={t('product:settings.panes.preferences.title')}
      description={t('product:settings.panes.preferences.description')}
    >
      <SettingsCard>
        <SettingsCardHeader>
          <SettingsCardTitle>{t('product:settings.appearance.title')}</SettingsCardTitle>
          <SettingsCardDescription>{t('product:settings.appearance.description')}</SettingsCardDescription>
        </SettingsCardHeader>
        <SettingsCardContent className="pb-6">
          <div role="radiogroup" aria-label={t('product:settings.appearance.title')} className="flex flex-wrap gap-2">
            {MODES.map(item => (
              <button
                key={item.mode}
                type="button"
                role="radio"
                aria-checked={mode === item.mode}
                data-testid={`settings-theme-${item.mode}`}
                onClick={() => setMode(item.mode)}
                className={cn(
                  'border-border text-muted-foreground flex h-10 items-center gap-2 rounded-[10px] border px-4 text-sm transition-colors duration-150 [&>svg]:size-4',
                  'hover:text-foreground focus-visible:ring-ring outline-none focus-visible:ring-2',
                  mode === item.mode && 'border-primary text-foreground bg-primary/10 font-medium'
                )}
              >
                {item.icon}
                {t(`product:settings.appearance.${item.mode}`)}
              </button>
            ))}
          </div>
        </SettingsCardContent>
      </SettingsCard>
      <LanguageSwitcher />
    </Pane>
  )
}
