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
  /** The window draws macOS's own close / minimise / zoom buttons over the top-left corner (D-072). */
  readonly macWindow: boolean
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
  /**
   * `macos` when the window has no title bar and macOS draws its buttons over the page's top-left
   * corner: the sidebar switch then sits right beside them and the top strip moves the window (D-072).
   */
  readonly windowControls?: 'macos'
  readonly children: ReactNode
}

/**
 * Chrome that moves the window when dragged. Electron ignores what is stacked above such an area, so
 * the areas are switched off while a dialog or a menu is open, and controls inside them stay clickable.
 */
const WINDOW_DRAG_CSS = `
.pf-window-drag { -webkit-app-region: drag; }
.pf-window-drag :is(a, button, input, select, textarea, [role='button'], [contenteditable='true']) { -webkit-app-region: no-drag; }
body:has([role='dialog'], [role='menu'], [role='listbox'], [data-radix-popper-content-wrapper]) .pf-window-drag { -webkit-app-region: no-drag; }
`

/**
 * 产品外壳（Web / Desktop 共用）：玻璃侧栏 + 内容区。
 * 进入时先确定工作区，再渲染页面；页面用 ProductPage 提供顶栏。
 */
export function ProductShell({ user, platform = 'web', aboutVersion, windowControls, children }: ProductShellProps) {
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
  const macWindow = windowControls === 'macos'
  const chrome = useMemo(
    () => ({
      collapsed: sidebar.collapsed,
      toggleSidebar: sidebar.toggle,
      openSearch: ready ? () => setPaletteOpen(true) : undefined,
      macWindow
    }),
    [sidebar.collapsed, sidebar.toggle, ready, macWindow]
  )

  return (
    <SettingsProvider>
      <ShellChromeContext.Provider value={chrome}>
        <div data-window-controls={windowControls} className="bg-background flex h-dvh w-full max-md:flex-col">
          {macWindow ? (
            <>
              <style>{WINDOW_DRAG_CSS}</style>
              <SidebarToggle beside="window-buttons" />
            </>
          ) : null}
          <ProductSidebar user={user} collapsed={sidebar.collapsed} macWindow={macWindow} />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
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
              <div className="flex flex-1 flex-col items-center justify-center gap-4" role="status">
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
 * name as a tooltip, so pages get the width back (D-070). Search lives in the page header. It carries
 * no logo or product name: inside the app the room goes to the work (D-072).
 *
 * In a macOS window the expanded sidebar keeps its top row free for the window's buttons and the
 * sidebar switch; the rail starts below the page header, which then runs the window's full width.
 */
function ProductSidebar({ user, collapsed, macWindow }: { user: User; collapsed: boolean; macWindow: boolean }) {
  const { t } = useTranslation(['product'])
  const active = useActiveSection()
  return (
    <aside
      data-testid="product-sidebar"
      data-collapsed={collapsed}
      className={cn(
        'border-border flex shrink-0 flex-col gap-3 border-r p-2 transition-[width] duration-200 ease-out motion-reduce:transition-none max-md:hidden',
        collapsed ? 'w-16 items-center' : 'w-58',
        macWindow && collapsed && 'mt-13'
      )}
    >
      {macWindow && !collapsed ? (
        <div data-testid="window-controls-row" className="pf-window-drag -mx-2 -mt-2 -mb-1 h-13 shrink-0" />
      ) : null}
      <nav aria-label={t('product:nav.label')} className="flex flex-col gap-0.5">
        {PRODUCT_NAV.map(item => {
          const label = t(`product:nav.${item.section}`)
          const link = (
            <GoLink
              key={item.section}
              href={item.href}
              aria-current={active === item.section ? 'page' : undefined}
              aria-label={collapsed ? label : undefined}
              className={cn(
                'text-muted-foreground flex h-8 items-center gap-2.5 rounded-md text-[13px] font-medium transition-colors duration-150 [&>svg]:size-4',
                'hover:text-foreground hover:bg-accent focus-visible:ring-ring outline-none focus-visible:ring-2',
                collapsed ? 'w-9 justify-center' : 'px-2.5',
                active === item.section && 'bg-muted text-foreground'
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
      className="border-border flex shrink-0 items-center justify-around border-t px-2 py-1 md:hidden"
    >
      {PRODUCT_NAV.map(item => (
        <GoLink
          key={item.section}
          href={item.href}
          aria-current={active === item.section ? 'page' : undefined}
          className={cn(
            'text-muted-foreground flex min-w-14 flex-col items-center gap-0.5 rounded-md px-3 py-1.5 text-[11px] font-medium [&>svg]:size-5',
            active === item.section && 'text-foreground'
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
        className="text-muted-foreground flex min-w-14 flex-col items-center gap-0.5 rounded-md px-3 py-1.5 text-[11px] font-medium [&>svg]:size-5"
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
        'hover:bg-accent focus-visible:ring-ring flex items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-2',
        collapsed ? 'p-1' : 'p-1.5'
      )}
    >
      <Avatar className="size-7">
        {user.image ? <AvatarImage src={user.image} alt="" /> : null}
        <AvatarFallback>{initial}</AvatarFallback>
      </Avatar>
      {collapsed ? null : (
        <>
          <span className="min-w-0 flex-1">
            <span className="text-foreground block truncate text-[13px] font-medium">{user.name}</span>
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
  /** The page lays itself out edge to edge (toolbars and tables that run the full width). */
  readonly flush?: boolean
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
        className="border-border text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:ring-ring flex h-8 w-full max-w-100 shrink items-center gap-2 rounded-md border px-2.5 text-[13px] outline-none transition-colors duration-150 focus-visible:ring-2 max-lg:hidden"
      >
        <Icons.Search className="size-4" />
        <span className="flex-1 truncate text-left">{t('product:topbar.search')}</span>
        <kbd className="text-muted-foreground font-sans text-xs">{shortcut}</kbd>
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

/**
 * The sidebar switch. In the page header it leads the bar. In a macOS window it sits on the centre
 * line of the window's own buttons instead: at the sidebar's top right corner while the sidebar is
 * open, and right beside the buttons once it is a rail (D-072, moved by D-073).
 */
function SidebarToggle({ beside = 'title' }: { beside?: 'title' | 'window-buttons' }) {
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
          data-beside={beside}
          aria-label={label}
          aria-expanded={!chrome.collapsed}
          aria-keyshortcuts="Meta+B Control+B"
          onClick={chrome.toggleSidebar}
          className={cn(
            'shrink-0 max-md:hidden',
            beside === 'window-buttons'
              ? cn(
                  'text-muted-foreground hover:text-foreground fixed top-3 z-10 size-7 transition-[left] duration-200 ease-out motion-reduce:transition-none [&_svg]:size-4',
                  chrome.collapsed ? 'left-23' : 'left-49'
                )
              : '-ml-1.5 size-8'
          )}
        >
          <Icons.PanelLeft />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * 页面骨架：贴边的顶栏（底部一条细线）和可滚动的内容区（D-073）。顶栏从左到右：侧栏开关、标题、搜索、页面操作、Activity、通知、New。
 * 内容区默认带页边距；`flush` 的页面自己排到边（例如资产库的工具栏和表格）。
 * 搜索在每个页面的同一位置（D-070）；标题区被页面自己占满时（例如文档的面包屑）它缩成一个图标。
 */
export function ProductPage({ title, heading, subtitle, actions, flush = false, children }: ProductPageProps) {
  const chrome = useContext(ShellChromeContext)
  const macWindow = chrome?.macWindow ?? false
  // In a macOS window the switch lives beside the window's buttons, not in this bar.
  const toggle = macWindow ? null : <SidebarToggle />
  return (
    <>
      <header
        data-testid="product-header"
        className={cn(
          'border-border flex h-13 shrink-0 items-center gap-3 border-b px-5 max-md:px-4',
          macWindow && 'pf-window-drag',
          // Over the rail the bar runs the window's full width and clears the window's buttons and the switch.
          macWindow && chrome?.collapsed && 'md:-ml-16 md:pl-33'
        )}
      >
        {heading ? (
          <>
            {/* A custom heading fills the bar itself, so search stays an icon. */}
            {toggle}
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
              {toggle}
              <h1 className="text-foreground truncate text-[15px] font-semibold">{title}</h1>
              {subtitle ? <span className="text-muted-foreground shrink-0 text-[13px]">{subtitle}</span> : null}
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
      <main
        data-flush={flush || undefined}
        className={cn('min-h-0 flex-1 overflow-y-auto', !flush && 'p-6 max-md:p-4')}
      >
        {children}
      </main>
    </>
  )
}
