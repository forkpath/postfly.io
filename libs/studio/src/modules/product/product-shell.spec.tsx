import type { User } from '@libs/auth-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ProductPage,
  ProductShell,
  SIDEBAR_AUTO_COLLAPSE_QUERY,
  SIDEBAR_STORAGE_KEY,
  useSidebarCollapsed
} from './product-shell'

const shell = vi.hoisted(() => ({ palette: vi.fn(), openSettings: vi.fn(), pathname: '/library' }))

vi.mock('@libs/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@tanstack/react-router', () => ({ useLocation: () => ({ pathname: shell.pathname }) }))
vi.mock('@libs/api-client', () => ({ resolveWorkspace: () => Promise.resolve({ organizationId: 'org-1' }) }))
vi.mock('../../lib/auth/client', () => ({ authClient: { organization: {} } }))
vi.mock('../../common/components/go-link', () => ({
  GoLink: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  )
}))
vi.mock('../settings', () => ({
  SettingsProvider: ({ children }: { children: React.ReactNode }) => children,
  SettingsDialog: () => null,
  useSettings: () => ({ open: shell.openSettings })
}))
vi.mock('./activity', () => ({ ActivityButton: () => null }))
vi.mock('./notifications', () => ({ NotificationsButton: () => null }))
vi.mock('./flags', () => ({ useFeatureFlags: () => undefined }))
vi.mock('./library/library-intent', () => ({
  LibraryIntentProvider: ({ children }: { children: React.ReactNode }) => children
}))
vi.mock('./uploads', () => ({ UploadsProvider: ({ children }: { children: React.ReactNode }) => children }))
vi.mock('./upload-ui', () => ({
  DropZone: ({ children }: { children: React.ReactNode }) => children,
  UploadDialog: () => null,
  UploadMenu: () => null,
  UploadTray: () => null
}))
vi.mock('./command/command-palette', () => ({
  CommandPalette: ({ open }: { open: boolean }) => {
    shell.palette(open)
    return open ? <div data-testid="palette" /> : null
  }
}))

/** A window-width stand-in: tests flip `matches` and fire the change listeners. */
function fakeMedia(matches: boolean) {
  const listeners = new Set<() => void>()
  const media = {
    matches,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener)
  }
  const matchMedia = vi.fn(() => media)
  vi.stubGlobal('matchMedia', matchMedia)
  return {
    matchMedia,
    set(next: boolean) {
      media.matches = next
      act(() => listeners.forEach(listener => listener()))
    }
  }
}
const press = (target: EventTarget, init: KeyboardEventInit) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  })

beforeEach(() => {
  window.localStorage.clear()
  shell.palette.mockReset()
  shell.openSettings.mockReset()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('sidebar width', () => {
  it('starts expanded, and remembers a collapse on this device', () => {
    const media = fakeMedia(false)
    const first = renderHook(useSidebarCollapsed)
    expect(media.matchMedia).toHaveBeenCalledWith(SIDEBAR_AUTO_COLLAPSE_QUERY)
    expect(first.result.current.collapsed).toBe(false)
    act(() => first.result.current.toggle())
    expect(first.result.current.collapsed).toBe(true)
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('collapsed')
    first.unmount()
    const second = renderHook(useSidebarCollapsed)
    expect(second.result.current.collapsed).toBe(true)
    act(() => second.result.current.toggle())
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('expanded')
  })

  it('is a rail in a narrow window without changing what is remembered', () => {
    const media = fakeMedia(true)
    const { result } = renderHook(useSidebarCollapsed)
    expect(result.current.collapsed).toBe(true)
    // Opening it in a narrow window lasts only while the window stays narrow.
    act(() => result.current.toggle())
    expect(result.current.collapsed).toBe(false)
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBeNull()
    media.set(false)
    expect(result.current.collapsed).toBe(false)
    media.set(true)
    expect(result.current.collapsed).toBe(true)
  })

  it('toggles with ⌘B or Ctrl+B, but leaves the keys to the editor while typing', () => {
    fakeMedia(false)
    const { result } = renderHook(useSidebarCollapsed)
    press(window, { key: 'b', metaKey: true })
    expect(result.current.collapsed).toBe(true)
    press(window, { key: 'B', ctrlKey: true })
    expect(result.current.collapsed).toBe(false)
    press(window, { key: 'b', ctrlKey: true, shiftKey: true })
    press(window, { key: 'b' })
    expect(result.current.collapsed).toBe(false)
    const field = document.createElement('textarea')
    document.body.append(field)
    press(field, { key: 'b', metaKey: true })
    expect(result.current.collapsed).toBe(false)
    field.remove()
  })

  it('still toggles when the device refuses storage', () => {
    fakeMedia(false)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    const { result } = renderHook(useSidebarCollapsed)
    act(() => result.current.toggle())
    expect(result.current.collapsed).toBe(true)
    setItem.mockRestore()
  })
})

describe('product shell chrome', () => {
  const user = { id: 'u1', name: 'Mira Chen', email: 'mira@example.com' } as unknown as User
  function renderShell(page = <ProductPage title="Library">content</ProductPage>, windowControls?: 'macos') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <ProductShell user={user} windowControls={windowControls}>
          {page}
        </ProductShell>
      </QueryClientProvider>
    )
  }
  const sidebar = () => screen.getByTestId('product-sidebar')

  it('collapses to a rail of labelled icons from the header and expands again', async () => {
    fakeMedia(false)
    renderShell()
    const toggle = await screen.findByTestId('sidebar-toggle')
    expect(sidebar().getAttribute('data-collapsed')).toBe('false')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.getAttribute('aria-label')).toBe('product:topbar.collapseSidebar')
    expect(sidebar().textContent).toContain('product:nav.library')
    expect(sidebar().textContent).toContain('mira@example.com')

    fireEvent.click(toggle)
    expect(sidebar().getAttribute('data-collapsed')).toBe('true')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('aria-label')).toBe('product:topbar.expandSidebar')
    // Names leave the rail but stay available to assistive tech, and the current page stays marked.
    expect(sidebar().textContent).not.toContain('product:nav.library')
    expect(sidebar().textContent).not.toContain('mira@example.com')
    const links = Array.from(sidebar().querySelectorAll('nav a'))
    expect(links.map(link => link.getAttribute('aria-label'))).toEqual(
      ['home', 'library', 'studio', 'radar', 'publish'].map(section => `product:nav.${section}`)
    )
    expect(links[1]?.getAttribute('aria-current')).toBe('page')
    // The account still opens Settings from the rail.
    fireEvent.click(screen.getByTestId('account-button'))
    expect(shell.openSettings).toHaveBeenCalledTimes(1)

    fireEvent.click(toggle)
    expect(sidebar().getAttribute('data-collapsed')).toBe('false')
  })

  it('searches from the header, not the sidebar, and opens the command palette', async () => {
    fakeMedia(false)
    renderShell()
    const search = await screen.findByTestId('header-search')
    expect(sidebar().contains(search)).toBe(false)
    expect(sidebar().querySelector('[aria-keyshortcuts*="K"]')).toBeNull()
    await waitFor(() => expect((search as HTMLButtonElement).disabled).toBe(false))
    expect(screen.queryByTestId('palette')).toBeNull()
    fireEvent.click(search)
    expect(screen.getByTestId('palette')).toBeTruthy()
  })

  it('keeps search as an icon on pages whose heading fills the bar', async () => {
    fakeMedia(false)
    renderShell(
      <ProductPage title="Doc" heading={<div data-testid="crumbs" />}>
        content
      </ProductPage>
    )
    const compact = await screen.findByTestId('header-search-compact')
    expect(compact.getAttribute('aria-label')).toBe('product:topbar.search')
    expect(screen.queryByTestId('header-search')).toBeNull()
    await waitFor(() => expect((compact as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(compact)
    expect(screen.getByTestId('palette')).toBeTruthy()
  })

  it('shows no logo or product name in the sidebar, open or as a rail (D-072)', async () => {
    fakeMedia(false)
    renderShell()
    const toggle = await screen.findByTestId('sidebar-toggle')
    for (const state of ['false', 'true']) {
      expect(sidebar().getAttribute('data-collapsed')).toBe(state)
      // The sidebar starts with the destinations: nothing sits above them.
      expect(sidebar().firstElementChild?.tagName).toBe('NAV')
      expect(sidebar().textContent).not.toMatch(/postfly/i)
      expect(sidebar().querySelector('[aria-label="Postfly"]')).toBeNull()
      fireEvent.click(toggle)
    }
    // Outside a macOS window the switch leads the page header and nothing is reserved for window buttons.
    expect(screen.getByTestId('product-header').contains(toggle)).toBe(true)
    expect(toggle.getAttribute('data-beside')).toBe('title')
    expect(screen.queryByTestId('window-controls-row')).toBeNull()
  })

  it("puts the sidebar switch on the window buttons' line in a macOS window: sidebar corner when open, beside the buttons as a rail (D-073)", async () => {
    fakeMedia(false)
    renderShell(undefined, 'macos')
    // The switch is there before the workspace is ready; the header comes with the page.
    const header = await screen.findByTestId('product-header')
    const toggle = screen.getByTestId('sidebar-toggle')
    expect(screen.getAllByTestId('sidebar-toggle')).toHaveLength(1)
    expect(toggle.getAttribute('data-beside')).toBe('window-buttons')
    expect(header.contains(toggle)).toBe(false)
    expect(sidebar().contains(toggle)).toBe(false)
    expect(toggle.className).toContain('fixed')

    // Open: the sidebar keeps its top row free for the window buttons and the switch; that row moves the window.
    const row = screen.getByTestId('window-controls-row')
    expect(sidebar().firstElementChild).toBe(row)
    expect(row.className).toContain('pf-window-drag')
    expect(header.className).toContain('pf-window-drag')
    expect(header.className).not.toContain('md:-ml-16')
    expect(sidebar().className).not.toContain('mt-13')
    // Open, the switch sits at the sidebar's top right corner.
    expect(toggle.className).toContain('left-49')

    // Rail: the header runs the full width and clears the buttons; the rail starts below it.
    fireEvent.click(toggle)
    expect(sidebar().getAttribute('data-collapsed')).toBe('true')
    expect(screen.queryByTestId('window-controls-row')).toBeNull()
    expect(header.className).toContain('md:-ml-16')
    expect(header.className).toContain('md:pl-33')
    expect(sidebar().className).toContain('mt-13')
    expect(toggle.className).toContain('left-23')
    expect(screen.getByTestId('sidebar-toggle')).toBe(toggle)
    expect(sidebar().textContent).not.toMatch(/postfly/i)

    fireEvent.click(toggle)
    expect(screen.getByTestId('window-controls-row')).toBeTruthy()
  })

  it('sits flush to the window edges with hairlines instead of floating glass panels (D-073)', async () => {
    fakeMedia(false)
    renderShell()
    const header = await screen.findByTestId('product-header')
    for (const region of [sidebar(), header]) {
      expect(region.className).not.toMatch(/glass|rounded|shadow/)
      expect(region.className).toContain('border-border')
    }
    expect(sidebar().className).toContain('border-r')
    expect(header.className).toContain('border-b')
    // The shell itself leaves no margin around the regions.
    expect(sidebar().parentElement?.className).not.toMatch(/\bp-\d|gap-/)
  })

  it('gives a page a margin unless the page lays itself out edge to edge', () => {
    const { rerender } = render(<ProductPage title="Home">content</ProductPage>)
    expect(screen.getByRole('main').className).toContain('p-6')
    rerender(
      <ProductPage title="Library" flush>
        content
      </ProductPage>
    )
    expect(screen.getByRole('main').className).not.toContain('p-6')
    expect(screen.getByRole('main').getAttribute('data-flush')).toBe('true')
  })

  it('renders a page on its own without shell controls', () => {
    render(<ProductPage title="Library">content</ProductPage>)
    expect(screen.queryByTestId('sidebar-toggle')).toBeNull()
    expect(screen.queryByTestId('header-search')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Library')
  })
})
