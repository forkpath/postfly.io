import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { useNavigationStore } from './navigation-store'
import { useNavigationRoute } from './use-navigation-route'

const menu = [{ href: '/admin' }, { href: '/reports' }]
beforeEach(() => useNavigationStore.getState().resetNavigation())
afterEach(cleanup)

describe('navigation history', () => {
  it('remembers child routes without replacing them with the module root', () => {
    const { rerender } = renderHook(({ path }) => useNavigationRoute(menu, path), {
      initialProps: { path: '/admin/users' }
    })
    rerender({ path: '/admin' })
    expect(useNavigationStore.getState().getLastVisitedRoute('/admin', '/fallback')).toBe('/admin/users')
    rerender({ path: '/reports/weekly' })
    expect(useNavigationStore.getState().getLastVisitedRoute('/reports', '/fallback')).toBe('/reports/weekly')
  })

  it('requires a path boundary for module prefixes', () => {
    const { rerender } = renderHook(({ path }) => useNavigationRoute(menu, path), {
      initialProps: { path: '/administrator/users' }
    })
    rerender({ path: '/adminx' })
    expect(useNavigationStore.getState().lastVisitedRoutes).toEqual({})
  })
})
