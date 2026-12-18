import type { ReactNode } from 'react'
import type { User } from '@libs/auth-contract'

import { createContext, useContext, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from '@tanstack/react-router'

import { resolveWorkspace } from '@libs/api-client'
import { hasAdminPermission } from '@libs/auth-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icons
} from '@libs/ui-web'

import { GoLink } from '../../common/components/go-link'
import { pathsConfig } from '../../config/paths'
import { authClient } from '../../lib/auth/client'
import { useTheme } from '../../lib/privider/theme'
import { ActivityButton } from './activity'
import { CommandPalette } from './command/command-palette'
import { useFeatureFlags } from './flags'
import { LibraryIntentProvider } from './library/library-intent'
import { activeProductSection, PRODUCT_NAV } from './nav'
import { DropZone, UploadDialog, UploadMenu, UploadTray } from './upload-ui'
import { UploadsProvider } from './uploads'

const WorkspaceContext = createContext<string | null>(null)

/** 当前工作区（组织）id；只能在 ProductShell 内使用。 */
export function useWorkspaceId(): string {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('useWorkspaceId must be used inside ProductShell')
  return value
}

const ProductUserContext = createContext<User | null>(null)

/** The signed-in person; only inside ProductShell. */
export function useProductUser(): User {
  const value = useContext(ProductUserContext)
  if (!value) throw new Error('useProductUser must be used inside ProductShell')
  return value
}

const workspaceClient = {
  listOrganizations: async () =>
    ((await authClient.organization.list({})) as unknown as Array<{ id: string }> | null) ?? [],
  activeOrganizationId: async () => {
    const session = (await authClient.getSession()) as unknown as {
      session?: { activeOrganizationId?: string | null }
    } | null
    return session?.session?.activeOrganizationId ?? null
  },
  setActive: (organizationId: string) => authClient.organization.setActive({ organizationId }),
  create: async (input: { name: string; slug: string }) =>
    (await authClient.organization.create(input)) as unknown as { id: string }
}

export interface ProductShellProps {
  readonly user: User
  /** 账号设置与管理后台的入口；没有这些页面的端（Desktop）传 false。 */
  readonly accountLinks?: boolean
  readonly children: ReactNode
}

/**
 * 产品外壳（Web / Desktop 共用）：玻璃侧栏 + 内容区。
 * 进入时先确定工作区，再渲染页面；页面用 ProductPage 提供顶栏。
 */
export function ProductShell({ user, accountLinks = true, children }: ProductShellProps) {
  const { t } = useTranslation(['product'])
  const name = user.name?.trim()
  // 启动时拉取功能开关，页面里的 useFeatureFlag 直接读缓存。
  useFeatureFlags()
  const workspace = useQuery({
    queryKey: ['product', 'workspace', user.id],
    queryFn: () =>
      resolveWorkspace(workspaceClient, {
        name: name ? t('product:workspace.defaultName', { name }) : t('product:workspace.fallbackName')
      }),
    staleTime: Infinity,
    retry: 1
  })

  // ⌘K / Ctrl+K 在任何页面打开命令面板；工作区就绪前没有可搜的内容，按键不生效。
  const [paletteOpen, setPaletteOpen] = useState(false)
  const ready = Boolean(workspace.data)
  useEffect(() => {
    if (!ready) return
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen(current => !current)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ready])

  return (
    <div className="flex h-dvh w-full gap-3 p-3 max-md:flex-col max-md:gap-2 max-md:p-2">
      <ProductSidebar
        user={user}
        accountLinks={accountLinks}
        onSearch={ready ? () => setPaletteOpen(true) : undefined}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 max-md:gap-2">
        {workspace.data ? (
          <WorkspaceContext.Provider value={workspace.data.organizationId}>
            <ProductUserContext.Provider value={user}>
              <LibraryIntentProvider>
                <UploadsProvider organizationId={workspace.data.organizationId}>
                  <DropZone>{children}</DropZone>
                  <UploadTray />
                  <UploadDialog />
                </UploadsProvider>
                <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
              </LibraryIntentProvider>
            </ProductUserContext.Provider>
          </WorkspaceContext.Provider>
        ) : (
          <div className="glass flex flex-1 flex-col items-center justify-center gap-4 rounded-[20px]" role="status">
            {workspace.isError ? (
              <>
                <p className="text-muted-foreground text-sm">{t('product:workspace.error')}</p>
                <Button variant="outline" size="sm" onClick={() => void workspace.refetch()}>
                  {t('product:workspace.retry')}
                </Button>
              </>
            ) : (
              <>
                <Icons.Loader2 className="text-muted-foreground size-5 animate-spin motion-reduce:animate-none" />
                <p className="text-muted-foreground text-sm">{t('product:workspace.preparing')}</p>
              </>
            )}
          </div>
        )}
      </div>
      <ProductBottomNav />
    </div>
  )
}

function useActiveSection() {
  const { pathname } = useLocation()
  return activeProductSection(pathname)
}

/** 快捷键提示随系统变化；首屏先按 Ctrl 渲染，避免服务端与浏览器输出不一致。 */
function usePaletteShortcut(): string {
  const [mac, setMac] = useState(false)
  useEffect(() => setMac(/mac|iphone|ipad/i.test(window.navigator.userAgent)), [])
  return mac ? '⌘K' : 'Ctrl K'
}

function ProductSidebar({
  user,
  accountLinks,
  onSearch
}: {
  user: User
  accountLinks: boolean
  onSearch?: () => void
}) {
  const { t } = useTranslation(['product'])
  const active = useActiveSection()
  const shortcut = usePaletteShortcut()
  return (
    <aside className="glass flex w-62 shrink-0 flex-col gap-4 rounded-[28px] p-3 max-md:hidden">
      <GoLink href={pathsConfig.app.home} className="flex items-center gap-2 px-2 pt-2" aria-label="Postfly">
        <Icons.Logo className="text-primary h-7" />
        <Icons.LogoText className="text-foreground h-4" />
      </GoLink>
      <button
        type="button"
        disabled={!onSearch}
        onClick={onSearch}
        aria-keyshortcuts="Meta+K Control+K"
        className="glass-thin text-muted-foreground hover:text-foreground focus-visible:ring-ring flex h-10 items-center gap-2 rounded-[14px] px-3 text-sm outline-none transition-colors duration-150 focus-visible:ring-2"
      >
        <Icons.Search className="size-4" />
        <span className="flex-1 truncate text-left">{t('product:topbar.search')}</span>
        <kbd className="bg-muted rounded-md px-1.5 py-0.5 font-sans text-xs">{shortcut}</kbd>
      </button>
      <nav aria-label={t('product:nav.label')} className="flex flex-col gap-1">
        {PRODUCT_NAV.map(item => (
          <GoLink
            key={item.section}
            href={item.href}
            aria-current={active === item.section ? 'page' : undefined}
            className={cn(
              'text-muted-foreground flex h-10 items-center gap-3 rounded-[14px] px-3 text-sm font-medium transition-colors duration-150 [&>svg]:size-4.5',
              'hover:text-foreground hover:bg-glass-strong focus-visible:ring-ring outline-none focus-visible:ring-2',
              active === item.section && 'glass-thin text-foreground'
            )}
          >
            {item.icon}
            <span>{t(`product:nav.${item.section}`)}</span>
          </GoLink>
        ))}
      </nav>
      <div className="flex-1" />
      <AccountMenu user={user} accountLinks={accountLinks} />
    </aside>
  )
}

function ProductBottomNav() {
  const { t } = useTranslation(['product'])
  const active = useActiveSection()
  return (
    <nav
      aria-label={t('product:nav.label')}
      className="glass flex shrink-0 items-center justify-around rounded-full p-1.5 md:hidden"
    >
      {PRODUCT_NAV.map(item => (
        <GoLink
          key={item.section}
          href={item.href}
          aria-current={active === item.section ? 'page' : undefined}
          className={cn(
            'text-muted-foreground flex min-w-14 flex-col items-center gap-0.5 rounded-full px-3 py-1.5 text-[11px] font-medium [&>svg]:size-5',
            active === item.section && 'glass-thin text-foreground'
          )}
        >
          {item.icon}
          <span>{t(`product:nav.${item.section}`)}</span>
        </GoLink>
      ))}
    </nav>
  )
}

function AccountMenu({ user, accountLinks }: { user: User; accountLinks: boolean }) {
  const { t } = useTranslation(['product'])
  const { toggleMode } = useTheme()
  const initial = (user.name || user.email || '?').trim().charAt(0).toUpperCase()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('product:topbar.account')}
          className="hover:bg-glass-strong focus-visible:ring-ring flex items-center gap-3 rounded-[14px] p-2 text-left outline-none focus-visible:ring-2"
        >
          <Avatar className="size-8">
            {user.image ? <AvatarImage src={user.image} alt="" /> : null}
            <AvatarFallback>{initial}</AvatarFallback>
          </Avatar>
          <span className="min-w-0 flex-1">
            <span className="text-foreground block truncate text-sm font-medium">{user.name}</span>
            <span className="text-muted-foreground block truncate text-xs">{user.email}</span>
          </span>
          <Icons.ChevronsUpDown className="text-muted-foreground size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-56">
        <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {accountLinks && (
          <>
            <DropdownMenuItem asChild>
              <GoLink href={pathsConfig.user.profile} className="flex items-center gap-2">
                <Icons.Settings className="size-4" />
                {t('product:topbar.settings')}
              </GoLink>
            </DropdownMenuItem>
            {hasAdminPermission(user) && (
              <DropdownMenuItem asChild>
                <GoLink href={pathsConfig.admin.index} className="flex items-center gap-2">
                  <Icons.Shield className="size-4" />
                  {t('product:topbar.admin')}
                </GoLink>
              </DropdownMenuItem>
            )}
          </>
        )}
        <DropdownMenuItem onSelect={toggleMode}>
          <Icons.SunMoon className="size-4" />
          {t('product:topbar.theme')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void authClient.signOut()}>
          <Icons.LogOut className="size-4" />
          {t('product:topbar.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export interface ProductPageProps {
  readonly title: string
  /** Replaces the plain title in the top bar, for pages with their own breadcrumb or editable title. */
  readonly heading?: ReactNode
  /** 标题右侧的次要信息，例如「1,284 assets」。 */
  readonly subtitle?: ReactNode
  /** 顶栏右侧、全局操作之前的页面级操作。 */
  readonly actions?: ReactNode
  readonly children: ReactNode
}

/** 页面骨架：玻璃顶栏（标题 + Activity、通知、New）和可滚动的内容区。 */
export function ProductPage({ title, heading, subtitle, actions, children }: ProductPageProps) {
  const { t } = useTranslation(['product'])
  return (
    <>
      <header className="glass flex h-15 shrink-0 items-center gap-3 rounded-[20px] px-5 max-md:px-4">
        {heading ?? <h1 className="text-foreground text-lg font-semibold">{title}</h1>}
        {subtitle ? <span className="text-muted-foreground text-sm">{subtitle}</span> : null}
        {/* A custom heading fills the bar itself. */}
        {heading ? null : <div className="flex-1" />}
        {actions}
        <ActivityButton />
        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-full"
          disabled
          aria-label={t('product:topbar.notifications')}
        >
          <Icons.Bell className="size-4.5" />
        </Button>
        <UploadMenu />
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto rounded-[20px]">{children}</main>
    </>
  )
}
