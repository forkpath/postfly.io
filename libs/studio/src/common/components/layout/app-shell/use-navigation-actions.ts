import type { MouseEvent } from 'react'
import type { AppShellMenuItem } from './types'

import { useLocation, useNavigate } from '@tanstack/react-router'

import { isKey, useTranslation } from '@libs/i18n'

import { useNavigationStore } from './navigation-store'
import { isNavigationPathActive } from './use-navigation-route'

export function useNavigationActions() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { t, i18n } = useTranslation('common')
  const getLastVisitedRoute = useNavigationStore(state => state.getLastVisitedRoute)

  const navigateTo = (prefix: string, fallback: string) => {
    const to = getLastVisitedRoute(prefix, fallback)
    if (pathname !== to) void navigate({ to })
  }
  const navigateToMenu = (item: AppShellMenuItem) => navigateTo(item.href, item.defaultSubRoute || item.href)
  const handleMenuItemClick = (item: AppShellMenuItem, event: MouseEvent) => {
    event.preventDefault()
    navigateToMenu(item)
  }
  return {
    t,
    translateLabel: (label: string) => (isKey(label, i18n, 'common') ? t(label) : label),
    isMenuActive: (href: string) => isNavigationPathActive(pathname, href),
    navigateToMenu,
    handleMenuItemClick
  }
}
