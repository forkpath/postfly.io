import type { ReactNode } from 'react'
import type { SettingsSection } from './settings-context'
import type { User } from '@libs/auth-contract'

import { hasAdminPermission } from '@libs/auth-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Icons,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@libs/ui-web'

import { GoLink } from '../../common/components/go-link'
import { appConfig } from '../../config/app'
import { pathsConfig } from '../../config/paths'
import { authClient } from '../../lib/auth/client'
import { AboutPane } from './about-pane'
import { BillingPane } from './billing-pane'
import { PreferencesPane } from './preferences-pane'
import { ProfilePane } from './profile-pane'
import { SecurityPane } from './security-pane'
import { useSettings } from './settings-context'
import { useWorkspace } from './use-workspace'
import { WorkspaceGeneralPane } from './workspace-general-pane'
import { WorkspaceMembersPane } from './workspace-members-pane'

interface NavItem {
  readonly section: SettingsSection
  readonly icon: ReactNode
}

const GROUPS: ReadonlyArray<{ readonly id: 'account' | 'workspace' | 'app'; readonly items: readonly NavItem[] }> = [
  {
    id: 'account',
    items: [
      { section: 'profile', icon: <Icons.UserRound /> },
      { section: 'preferences', icon: <Icons.SunMoon /> },
      { section: 'security', icon: <Icons.Lock /> }
    ]
  },
  {
    id: 'workspace',
    items: [
      { section: 'workspace', icon: <Icons.Building /> },
      { section: 'members', icon: <Icons.UsersRound /> },
      { section: 'billing', icon: <Icons.CreditCard /> }
    ]
  },
  { id: 'app', items: [{ section: 'about', icon: <Icons.Info /> }] }
]

export interface SettingsDialogProps {
  readonly user: User
  /** Desktop has no plan page yet and no admin console: both stay on the web (D-069). */
  readonly platform: 'web' | 'desktop'
  /** What the About page shows for the version; the desktop app passes its version and update check. */
  readonly aboutVersion?: ReactNode
}

/**
 * One dialog for everything about the account and the workspace, opened from the account button
 * at the bottom of the sidebar, over whatever page is open (D-069). The left column groups the
 * pages the same way the mobile Me tab does; signing out is an action, so it sits with the
 * signed-in account at the bottom instead of among the pages.
 */
export function SettingsDialog({ user, platform, aboutVersion }: SettingsDialogProps) {
  const { t } = useTranslation(['product'])
  const { section, open, close } = useSettings()
  const hidden = platform === 'desktop' ? new Set<SettingsSection>(['billing']) : new Set<SettingsSection>()
  const current = section && !hidden.has(section) ? section : section ? 'profile' : null
  const workspaceName = useWorkspace().workspace?.name
  const panes: Record<SettingsSection, () => ReactNode> = {
    profile: () => <ProfilePane />,
    preferences: () => <PreferencesPane />,
    security: () => <SecurityPane platform={platform} />,
    workspace: () => <WorkspaceGeneralPane />,
    members: () => <WorkspaceMembersPane />,
    billing: () => <BillingPane />,
    about: () => <AboutPane version={aboutVersion} />
  }
  const initial = (user.name || user.email || '?').trim().charAt(0).toUpperCase()

  return (
    <Dialog open={current !== null} onOpenChange={next => (next ? undefined : close())}>
      <DialogContent
        data-testid="settings-dialog"
        className="flex h-[min(40rem,calc(100dvh-2rem))] gap-0 overflow-hidden p-0 sm:max-w-[60rem] max-md:flex-col"
      >
        <DialogTitle className="sr-only">{t('product:settings.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('product:settings.description')}</DialogDescription>

        <aside className="bg-glass-strong flex w-58 shrink-0 flex-col gap-1 p-3 max-md:w-full max-md:flex-row max-md:items-center max-md:overflow-x-auto max-md:pr-12">
          <p className="text-foreground px-2 pt-2 pb-1 text-lg font-semibold max-md:hidden" aria-hidden>
            {t('product:settings.title')}
          </p>
          <nav aria-label={t('product:settings.title')} className="flex flex-col gap-1 max-md:flex-row">
            {GROUPS.map(group => (
              <div key={group.id} className="flex flex-col gap-0.5 max-md:flex-row">
                <p className="text-muted-foreground truncate px-2 pt-3 pb-1 text-[11px] font-medium tracking-wider uppercase max-md:hidden">
                  {group.id === 'workspace' && workspaceName
                    ? t('product:settings.groups.workspaceNamed', { name: workspaceName })
                    : group.id === 'app'
                      ? appConfig.name
                      : t(`product:settings.groups.${group.id}`)}
                </p>
                {group.items
                  .filter(item => !hidden.has(item.section))
                  .map(item => (
                    <button
                      key={item.section}
                      type="button"
                      data-testid={`settings-nav-${item.section}`}
                      aria-current={current === item.section ? 'page' : undefined}
                      onClick={() => open(item.section)}
                      className={cn(
                        'text-muted-foreground flex h-9 shrink-0 items-center gap-2.5 rounded-[10px] px-2.5 text-sm transition-colors duration-150 [&>svg]:size-4',
                        'hover:text-foreground hover:bg-glass-strong focus-visible:ring-ring outline-none focus-visible:ring-2',
                        current === item.section && 'glass-thin text-foreground font-medium'
                      )}
                    >
                      {item.icon}
                      <span>{t(`product:settings.nav.${item.section}`)}</span>
                    </button>
                  ))}
                {group.id === 'app' && platform === 'web' && hasAdminPermission(user) ? (
                  <GoLink
                    href={pathsConfig.admin.index}
                    data-testid="settings-nav-admin"
                    className="text-muted-foreground hover:text-foreground hover:bg-glass-strong focus-visible:ring-ring flex h-9 shrink-0 items-center gap-2.5 rounded-[10px] px-2.5 text-sm outline-none focus-visible:ring-2 [&>svg]:size-4"
                  >
                    <Icons.Shield />
                    <span>{t('product:settings.nav.admin')}</span>
                  </GoLink>
                ) : null}
              </div>
            ))}
          </nav>
          <div className="flex-1" />
          <div className="border-border flex items-center gap-2.5 border-t px-1.5 pt-3 pb-1 max-md:border-0 max-md:p-0">
            <Avatar className="size-8 max-md:hidden">
              {user.image ? <AvatarImage src={user.image} alt="" /> : null}
              <AvatarFallback>{initial}</AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 max-md:hidden">
              <span className="text-foreground block truncate text-sm font-medium">{user.name}</span>
              <span className="text-muted-foreground block truncate text-xs">{user.email}</span>
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  data-testid="settings-sign-out"
                  aria-label={t('product:topbar.signOut')}
                  onClick={() => void authClient.signOut()}
                  className="border-border text-muted-foreground hover:text-foreground hover:bg-glass-strong focus-visible:ring-ring flex size-8 shrink-0 items-center justify-center rounded-[10px] border outline-none focus-visible:ring-2"
                >
                  <Icons.LogOut className="size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>{t('product:topbar.signOut')}</TooltipContent>
            </Tooltip>
          </div>
        </aside>

        <div
          data-testid={current ? `settings-pane-${current}` : undefined}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto p-8 max-md:p-4"
        >
          {current ? panes[current]() : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
