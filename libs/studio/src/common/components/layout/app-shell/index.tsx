import type { CSSProperties } from 'react'
import type { AppShellProps } from './types'

import { memo, useState } from 'react'
import { useLocation } from '@tanstack/react-router'

import { useTranslation } from '@libs/i18n'
import {
  Icons,
  Sidebar,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider
} from '@libs/ui-web'

import { pathsConfig } from '../../../../config/paths'
import { AccountSwitcher } from '../../../../modules/organization/account-switcher'
import { GoLink } from '../../go-link'
import { AppHeader } from './app-header'
import { PrimaryNavigation } from './primary-navigation'
import { useSecondaryNav } from './secondary-nav-context'
import { useHoverNavigation } from './use-hover-navigation'
import { isNavigationPathActive, useNavigationRoute } from './use-navigation-route'

export type { AppShellSubItem, AppShellMenuItem } from './types'
export type { SecondaryNavItem, SecondaryNavConfig, CustomSecondaryNavValue } from './secondary-nav-context'
export { SecondaryNavProvider, useSecondaryNav } from './secondary-nav-context'
export type { NavItem, NavGroup, NavStatCard, NavProgress } from './nav-config'
export { flattenNavConfig, getDefaultSubRoute } from './nav-config'
export { SecondaryNavRenderer } from './secondary-nav-renderer'

const AppShellInner = memo<AppShellProps>(({ user, menu, children, headerActions }) => {
  const { pathname } = useLocation()
  const secondaryNav = useSecondaryNav()
  const { t } = useTranslation('product')
  const [expandedMenu, setExpandedMenu] = useState<string | null>(null)
  const [sidebarVisible, setSidebarVisible] = useState(true)
  const hover = useHoverNavigation()
  useNavigationRoute(menu, pathname)

  const activeMenuItem = menu.find(item => isNavigationPathActive(pathname, item.href))
  const hasSecondaryNav = Boolean(secondaryNav?.desktopContent || activeMenuItem?.subItems?.length)
  const moduleNavContentReady = Boolean(secondaryNav?.desktopContent)
  const showModuleSecondaryNav = hasSecondaryNav && moduleNavContentReady
  const navigationProps = { sidebarVisible, expandedMenu, setExpandedMenu, hover }

  return (
    <>
      <Sidebar collapsible="icon" className="**:data-[slot=sidebar-inner]:bg-card">
        <SidebarHeader>
          <AccountSwitcher user={user} />
        </SidebarHeader>
        <PrimaryNavigation menu={menu} {...navigationProps} />
        {/* Account settings live in the product's Settings dialog (D-069); from here the way out is back to the app. */}
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip={t('settings.backToApp')}>
                <GoLink href={pathsConfig.app.home} data-testid="back-to-app">
                  <Icons.ArrowLeft />
                  <span>{t('settings.backToApp')}</span>
                </GoLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      {/* ========== 二级导航区域 ========== */}
      {sidebarVisible && (
        <>
          {/* 模块二级导航（showModuleSecondaryNav 已确保 desktopContent 非空） */}
          {showModuleSecondaryNav && (
            <div className="bg-muted sticky top-0 flex h-dvh w-65 flex-col border-r max-md:hidden">
              <div className="flex flex-1 flex-col overflow-y-auto">{secondaryNav?.desktopContent}</div>
            </div>
          )}
        </>
      )}

      {/* ========== 主内容区域 ========== */}
      <div className="flex flex-1 flex-col">
        <AppHeader
          onToggleSidebar={() => {
            hover.close()
            setSidebarVisible(prev => !prev)
          }}
          actions={headerActions}
          showSidebarToggle={hasSecondaryNav}
        />

        {/* 页面主内容 */}
        <main className="size-full flex-1 px-4 py-6 sm:px-6">{children}</main>

        {/* 页脚 */}
        <footer className="flex items-center justify-between gap-3 px-4 py-3 max-md:flex-col sm:px-6 md:gap-6">
          <p className="text-muted-foreground max-md:text-center text-sm text-balance">
            {`©${new Date().getFullYear()}`} Postfly
          </p>
        </footer>
      </div>
    </>
  )
})

AppShellInner.displayName = 'AppShellInner'

export const AppShell = memo<AppShellProps>(props => {
  return (
    <div className="flex min-h-dvh w-full">
      <SidebarProvider defaultOpen={false} style={{ '--sidebar-width-icon': '3.5625rem' } as CSSProperties}>
        <AppShellInner {...props} />
      </SidebarProvider>
    </div>
  )
})

AppShell.displayName = 'AppShell'
