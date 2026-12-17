import type { ChangeEvent, DragEvent, ReactNode } from 'react'
import type { User } from '@libs/auth-contract'

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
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
  Icons,
  Progress
} from '@libs/ui-web'

import { GoLink } from '../../common/components/go-link'
import { pathsConfig } from '../../config/paths'
import { authClient } from '../../lib/auth/client'
import { useTheme } from '../../lib/privider/theme'
import { CommandPalette } from './command/command-palette'
import { useFeatureFlags } from './flags'
import { LibraryIntentProvider } from './library/library-intent'
import { activeProductSection, PRODUCT_NAV } from './nav'
import { UploadsProvider, useUploads } from './uploads'

const WorkspaceContext = createContext<string | null>(null)

/** 当前工作区（组织）id；只能在 ProductShell 内使用。 */
export function useWorkspaceId(): string {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('useWorkspaceId must be used inside ProductShell')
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
            <LibraryIntentProvider>
              <UploadsProvider organizationId={workspace.data.organizationId}>
                <DropZone>{children}</DropZone>
                <UploadTray />
              </UploadsProvider>
              <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
            </LibraryIntentProvider>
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
  /** 标题右侧的次要信息，例如「1,284 assets」。 */
  readonly subtitle?: ReactNode
  /** 顶栏右侧、全局操作之前的页面级操作。 */
  readonly actions?: ReactNode
  readonly children: ReactNode
}

/** 页面骨架：玻璃顶栏（标题 + Activity、通知、New）和可滚动的内容区。 */
export function ProductPage({ title, subtitle, actions, children }: ProductPageProps) {
  const { t } = useTranslation(['product'])
  const uploads = useUploads()
  const input = useRef<HTMLInputElement>(null)
  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files?.length) uploads.start(Array.from(event.target.files))
    event.target.value = ''
  }
  return (
    <>
      <header className="glass flex h-15 shrink-0 items-center gap-3 rounded-[20px] px-5 max-md:px-4">
        <h1 className="text-foreground text-lg font-semibold">{title}</h1>
        {subtitle ? <span className="text-muted-foreground text-sm">{subtitle}</span> : null}
        <div className="flex-1" />
        {actions}
        {uploads.active > 0 && (
          <span
            className="glass-thin text-foreground flex h-9 items-center gap-2 rounded-full px-3 text-sm"
            role="status"
          >
            <Icons.Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
            {t('product:topbar.activityRunning', { count: uploads.active })}
          </span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-full"
          disabled
          aria-label={t('product:topbar.notifications')}
        >
          <Icons.Bell className="size-4.5" />
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept="image/*,video/*,audio/*,.md,.markdown,.txt,text/plain,text/markdown,text/html"
          onChange={onPick}
          data-testid="product-upload-input"
        />
        <Button className="rounded-full" onClick={() => input.current?.click()}>
          {t('product:topbar.new')}
        </Button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto rounded-[20px]">{children}</main>
    </>
  )
}

/** 把文件拖到产品区域任意位置即上传。 */
function DropZone({ children }: { children: ReactNode }) {
  const { t } = useTranslation(['product'])
  const uploads = useUploads()
  const depth = useRef(0)
  const [over, setOver] = useState(false)
  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files')
  const onDrop = useCallback(
    (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      depth.current = 0
      setOver(false)
      uploads.start(Array.from(event.dataTransfer.files))
    },
    [uploads]
  )
  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col gap-3 max-md:gap-2"
      onDragEnter={event => {
        if (!hasFiles(event)) return
        depth.current += 1
        setOver(true)
      }}
      onDragLeave={event => {
        if (!hasFiles(event)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setOver(false)
      }}
      onDragOver={event => {
        if (hasFiles(event)) event.preventDefault()
      }}
      onDrop={onDrop}
    >
      {children}
      {over && (
        <div className="glass-strong border-primary text-foreground pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-3 rounded-[20px] border-2 border-dashed text-base font-medium">
          <Icons.Upload className="size-5" />
          {t('product:library.dropHint')}
        </div>
      )}
    </div>
  )
}

function UploadTray() {
  const { t } = useTranslation(['product'])
  const { items, retry, dismiss } = useUploads()
  const visible = items.filter(item => item.state !== 'done')
  if (visible.length === 0) return null
  return (
    <ul
      aria-label={t('product:topbar.activity')}
      className="glass-strong shadow-glass-float fixed right-6 bottom-6 z-30 flex max-h-80 w-80 flex-col gap-3 overflow-y-auto rounded-[20px] p-4 max-md:right-3 max-md:bottom-20 max-md:w-[calc(100vw-1.5rem)]"
    >
      {visible.map(item => (
        <li key={item.key} className="flex flex-col gap-1.5 text-sm">
          <div className="flex items-center gap-2">
            <span
              className={cn('min-w-0 flex-1 truncate', item.state !== 'uploading' && 'text-destructive')}
              role={item.state === 'uploading' ? undefined : 'alert'}
            >
              {item.state === 'uploading' && t('product:library.uploading', { name: item.name })}
              {item.state === 'failed' && t('product:library.uploadFailed', { name: item.name })}
              {item.state === 'rejected' &&
                t(
                  item.rejection === 'tooLarge'
                    ? 'product:library.uploadTooLarge'
                    : 'product:library.uploadUnsupported',
                  {
                    name: item.name
                  }
                )}
            </span>
            {item.state === 'uploading' && (
              <span className="text-muted-foreground tabular-nums">
                {t('product:library.uploadProgress', { percent: item.percent })}
              </span>
            )}
            {item.state === 'failed' && (
              <Button variant="outline" size="xs" onClick={() => retry(item.key)}>
                {t('product:library.uploadRetry')}
              </Button>
            )}
            {item.state !== 'uploading' && (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('product:library.uploadDismiss')}
                onClick={() => dismiss(item.key)}
              >
                <Icons.X />
              </Button>
            )}
          </div>
          {item.state === 'uploading' && <Progress value={item.percent} className="h-1" />}
        </li>
      ))}
    </ul>
  )
}
