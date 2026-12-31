import type { ReactNode } from 'react'
import type { User } from '@libs/auth-contract'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from '@tanstack/react-router'

import { resolveWorkspace } from '@libs/api-client'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  Icons,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@libs/ui-web'

import { GoLink } from '../../common/components/go-link'
import { pathsConfig } from '../../config/paths'
import { authClient } from '../../lib/auth/client'
import { SettingsDialog, SettingsProvider, useSettings } from '../settings'
import { ActivityButton } from './activity'
import { CommandPalette } from './command/command-palette'
import { useFeatureFlags } from './flags'
import { LibraryIntentProvider } from './library/library-intent'
import { activeProductSection, PRODUCT_NAV } from './nav'
import { NotificationsButton } from './notifications'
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

/** Where the sidebar's width is remembered, per device. */
export const SIDEBAR_STORAGE_KEY = 'postfly.sidebar'
/** Below this window width the sidebar starts as a rail, so pages keep their room. */
export const SIDEBAR_AUTO_COLLAPSE_QUERY = '(max-width: 1099px)'

interface ShellChrome {
  /** The sidebar shows icons only. */
  readonly collapsed: boolean
  readonly toggleSidebar: () => void
  /** Opens the command palette; absent until the workspace is ready. */
  readonly openSearch?: () => void
}

const ShellChromeContext = createContext<ShellChrome | null>(null)

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/**
 * Whether the sidebar is a rail (D-070). The choice is remembered on this device; a narrow window
 * starts as a rail whatever was chosen, and toggling there lasts until the window changes size class.
 * ⌘B / Ctrl+B toggles, except while typing, where the editor uses it for bold.
 */
export function useSidebarCollapsed() {
  const [preferred, setPreferred] = useState(false)
  const [narrow, setNarrow] = useState(false)
  const [override, setOverride] = useState<boolean | null>(null)

  useEffect(() => {
    try {
      setPreferred(window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'collapsed')
    } catch {
      // Storage can be unavailable (private mode); the sidebar then just starts expanded.
    }
    const media = window.matchMedia?.(SIDEBAR_AUTO_COLLAPSE_QUERY)
    if (!media) return
    const sync = () => {
      setNarrow(media.matches)
      setOverride(null)
    }
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  const collapsed = override ?? (narrow || preferred)
  const toggle = useCallback(() => {
    const next = !collapsed
    if (narrow) {
      setOverride(next)
      return
    }
    setOverride(null)
    setPreferred(next)
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? 'collapsed' : 'expanded')
    } catch {
      // Not remembered, still toggled.
    }
  }, [collapsed, narrow])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 'b' || isEditable(event.target)) return
      event.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])

  return { collapsed, toggle }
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
  /** Which app this is. The desktop app leaves out what only works in a browser (plan, admin console). */
  readonly platform?: 'web' | 'desktop'
  /** What the About page shows for the version; the desktop app passes its version and update check. */
  readonly aboutVersion?: ReactNode
  readonly children: ReactNode
}

/**
 * 产品外壳（Web / Desktop 共用）：玻璃侧栏 + 内容区。
 * 进入时先确定工作区，再渲染页面；页面用 ProductPage 提供顶栏。
 */
export function ProductShell({ user, platform = 'web', aboutVersion, children }: ProductShellProps) {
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

  const sidebar = useSidebarCollapsed()
  const chrome = useMemo(
    () => ({
      collapsed: sidebar.collapsed,
      toggleSidebar: sidebar.toggle,
      openSearch: ready ? () => setPaletteOpen(true) : undefined
    }),
    [sidebar.collapsed, sidebar.toggle, ready]
  )

  return (
    <SettingsProvider>
      <ShellChromeContext.Provider value={chrome}>
        <div className="flex h-dvh w-full gap-3 p-3 max-md:flex-col max-md:gap-2 max-md:p-2">
          <ProductSidebar user={user} collapsed={sidebar.collapsed} />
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
              <div
                className="glass flex flex-1 flex-col items-center justify-center gap-4 rounded-[20px]"
                role="status"
              >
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
          <SettingsDialog user={user} platform={platform} aboutVersion={aboutVersion} />
        </div>
      </ShellChromeContext.Provider>
    </SettingsProvider>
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

/**
 * The sidebar: expanded it names every destination; collapsed it is a rail of icons, each with its
 * name as a tooltip, so pages get the width back (D-070). Search lives in the page header.
 */
function ProductSidebar({ user, collapsed }: { user: User; collapsed: boolean }) {
  const { t } = useTranslation(['product'])
  const active = useActiveSection()
  return (
    <aside
      data-testid="product-sidebar"
      data-collapsed={collapsed}
      className={cn(
        'glass flex shrink-0 flex-col gap-4 rounded-[28px] p-3 transition-[width] duration-200 ease-out motion-reduce:transition-none max-md:hidden',
        collapsed ? 'w-16 items-center' : 'w-62'
      )}
    >
      <GoLink
        href={pathsConfig.app.home}
        className={cn('flex items-center gap-2 pt-2', collapsed ? 'justify-center' : 'px-2')}
        aria-label="Postfly"
      >
        <Icons.Logo className="text-primary h-7" />
        {collapsed ? null : <Icons.LogoText className="text-foreground h-4" />}
      </GoLink>
      <nav aria-label={t('product:nav.label')} className="flex flex-col gap-1">
        {PRODUCT_NAV.map(item => {
          const label = t(`product:nav.${item.section}`)
          const link = (
            <GoLink
              key={item.section}
              href={item.href}
              aria-current={active === item.section ? 'page' : undefined}
              aria-label={collapsed ? label : undefined}
              className={cn(
                'text-muted-foreground flex h-10 items-center gap-3 rounded-[14px] text-sm font-medium transition-colors duration-150 [&>svg]:size-4.5',
                'hover:text-foreground hover:bg-glass-strong focus-visible:ring-ring outline-none focus-visible:ring-2',
                collapsed ? 'w-10 justify-center' : 'px-3',
                active === item.section && 'glass-thin text-foreground'
              )}
            >
              {item.icon}
              {collapsed ? null : <span>{label}</span>}
            </GoLink>
          )
          return collapsed ? (
            <Tooltip key={item.section}>
              <TooltipTrigger asChild>{link}</TooltipTrigger>
              <TooltipContent side="right">{label}</TooltipContent>
            </Tooltip>
          ) : (
            link
          )
        })}
      </nav>
      <div className="flex-1" />
      <AccountButton user={user} collapsed={collapsed} />
    </aside>
  )
}

function ProductBottomNav() {
  const { t } = useTranslation(['product'])
  const active = useActiveSection()
  const { open } = useSettings()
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
      {/* Narrow windows have no sidebar, so the account and its settings are reached from here. */}
      <button
        type="button"
        data-testid="account-button-compact"
        aria-haspopup="dialog"
        onClick={() => open()}
        className="text-muted-foreground flex min-w-14 flex-col items-center gap-0.5 rounded-full px-3 py-1.5 text-[11px] font-medium [&>svg]:size-5"
      >
        <Icons.UserRound />
        <span>{t('product:nav.me')}</span>
      </button>
    </nav>
  )
}

/** The signed-in account at the foot of the sidebar. It opens Settings, where signing out lives too (D-069). */
function AccountButton({ user, collapsed }: { user: User; collapsed: boolean }) {
  const { t } = useTranslation(['product'])
  const { open } = useSettings()
  const initial = (user.name || user.email || '?').trim().charAt(0).toUpperCase()
  return (
    <button
      type="button"
      data-testid="account-button"
      aria-label={t('product:topbar.settings')}
      aria-haspopup="dialog"
      onClick={() => open()}
      title={collapsed ? (user.name ?? user.email) : undefined}
      className={cn(
        'hover:bg-glass-strong focus-visible:ring-ring flex items-center gap-3 rounded-[14px] text-left outline-none focus-visible:ring-2',
        collapsed ? 'p-1' : 'p-2'
      )}
    >
      <Avatar className="size-8">
        {user.image ? <AvatarImage src={user.image} alt="" /> : null}
        <AvatarFallback>{initial}</AvatarFallback>
      </Avatar>
      {collapsed ? null : (
        <>
          <span className="min-w-0 flex-1">
            <span className="text-foreground block truncate text-sm font-medium">{user.name}</span>
            <span className="text-muted-foreground block truncate text-xs">{user.email}</span>
          </span>
          <Icons.Settings className="text-muted-foreground size-4" />
        </>
      )}
    </button>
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

/**
 * The header's way into the command palette. `field` is the wide search box, `icon` the button that
 * stands in for it where room is short: under `lg`, or always (`iconAlways`) on pages whose heading fills the bar.
 */
function HeaderSearch({ part, iconAlways = false }: { part: 'field' | 'icon'; iconAlways?: boolean }) {
  const { t } = useTranslation(['product'])
  const chrome = useContext(ShellChromeContext)
  const shortcut = usePaletteShortcut()
  if (!chrome) return null
  const common = {
    type: 'button' as const,
    disabled: !chrome.openSearch,
    onClick: chrome.openSearch,
    'aria-keyshortcuts': 'Meta+K Control+K'
  }
  if (part === 'field') {
    return (
      <button
        {...common}
        data-testid="header-search"
        className="glass-thin text-muted-foreground hover:text-foreground focus-visible:ring-ring flex h-10 w-full max-w-110 shrink items-center gap-2 rounded-[14px] px-3 text-sm outline-none transition-colors duration-150 focus-visible:ring-2 max-lg:hidden"
      >
        <Icons.Search className="size-4" />
        <span className="flex-1 truncate text-left">{t('product:topbar.search')}</span>
        <kbd className="bg-muted rounded-md px-1.5 py-0.5 font-sans text-xs">{shortcut}</kbd>
      </button>
    )
  }
  return (
    <Button
      {...common}
      variant="ghost"
      size="icon"
      data-testid="header-search-compact"
      aria-label={t('product:topbar.search')}
      className={cn('shrink-0', iconAlways ? undefined : 'lg:hidden')}
    >
      <Icons.Search />
    </Button>
  )
}

function SidebarToggle() {
  const { t } = useTranslation(['product'])
  const chrome = useContext(ShellChromeContext)
  if (!chrome) return null
  const label = chrome.collapsed ? t('product:topbar.expandSidebar') : t('product:topbar.collapseSidebar')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          data-testid="sidebar-toggle"
          aria-label={label}
          aria-expanded={!chrome.collapsed}
          aria-keyshortcuts="Meta+B Control+B"
          onClick={chrome.toggleSidebar}
          className="-ml-2 shrink-0 max-md:hidden"
        >
          <Icons.PanelLeft />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * 页面骨架：玻璃顶栏和可滚动的内容区。顶栏从左到右：侧栏开关、标题、搜索、页面操作、Activity、通知、New。
 * 搜索在每个页面的同一位置（D-070）；标题区被页面自己占满时（例如文档的面包屑）它缩成一个图标。
 */
export function ProductPage({ title, heading, subtitle, actions, children }: ProductPageProps) {
  return (
    <>
      <header className="glass flex h-15 shrink-0 items-center gap-3 rounded-[20px] px-5 max-md:px-4">
        {heading ? (
          <>
            {/* A custom heading fills the bar itself, so search stays an icon. */}
            <SidebarToggle />
            {heading}
            {subtitle ? <span className="text-muted-foreground text-sm">{subtitle}</span> : null}
            <HeaderSearch part="icon" iconAlways />
            {actions}
            <ActivityButton />
            <NotificationsButton />
            <UploadMenu />
          </>
        ) : (
          <>
            {/* Equal sides keep the search field on the bar's centre line whatever the title and actions are. */}
            <div className="flex min-w-0 flex-1 basis-0 items-center gap-3">
              <SidebarToggle />
              <h1 className="text-foreground truncate text-lg font-semibold">{title}</h1>
              {subtitle ? <span className="text-muted-foreground shrink-0 text-sm">{subtitle}</span> : null}
            </div>
            <HeaderSearch part="field" />
            <div className="flex flex-1 basis-0 items-center justify-end gap-3 max-lg:flex-none">
              <HeaderSearch part="icon" />
              {actions}
              <ActivityButton />
              <NotificationsButton />
              <UploadMenu />
            </div>
          </>
        )}
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto rounded-[20px]">{children}</main>
    </>
  )
}
