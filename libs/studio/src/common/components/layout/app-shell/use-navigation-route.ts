import { useEffect } from 'react'

import { useNavigationStore } from './navigation-store'

export function isNavigationPathActive(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(prefix + '/')
}

/** Remembers the last page visited in each module as the route changes. */
export function useNavigationRoute(menu: ReadonlyArray<{ href: string }>, pathname: string) {
  useEffect(() => {
    const { setLastVisitedRoute } = useNavigationStore.getState()
    const matches = (prefix: string) => isNavigationPathActive(pathname, prefix)

    const module = menu.find(item => matches(item.href))
    if (module && pathname !== module.href) setLastVisitedRoute(module.href, pathname)
  }, [menu, pathname])
}
