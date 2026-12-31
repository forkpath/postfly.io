import type { ReactNode } from 'react'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import { pathsConfig } from '../../config/paths'

/** The pages of the settings dialog, in the order the left column lists them (D-069). */
export const SETTINGS_SECTIONS = [
  'profile',
  'preferences',
  'security',
  'workspace',
  'members',
  'billing',
  'about'
] as const

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

export const isSettingsSection = (value: unknown): value is SettingsSection =>
  typeof value === 'string' && (SETTINGS_SECTIONS as readonly string[]).includes(value)

/** The address that opens the app with the settings dialog on `section`. Links from emails and sign-in providers land here. */
export const SETTINGS_PARAM = 'settings'

/** Where an old account page (`/user/<page>`) went: the app's home with the dialog open on that page. */
export function settingsAddress(page: string | undefined): string {
  const first = (page ?? '').split('/')[0]
  return `${pathsConfig.app.home}?${SETTINGS_PARAM}=${isSettingsSection(first) ? first : 'profile'}`
}

interface SettingsContextValue {
  /** The open page, or null while the dialog is closed. */
  readonly section: SettingsSection | null
  readonly open: (section?: SettingsSection) => void
  readonly close: () => void
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

/** Reads `?settings=<section>` once and takes it off the address, so a reload does not reopen the dialog. */
export function takeSettingsFromAddress(location: Pick<Location, 'href'>, history: Pick<History, 'replaceState'>) {
  const url = new URL(location.href)
  const value = url.searchParams.get(SETTINGS_PARAM)
  if (value === null) return null
  url.searchParams.delete(SETTINGS_PARAM)
  history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  return isSettingsSection(value) ? value : 'profile'
}

export function SettingsProvider({ children }: { readonly children: ReactNode }) {
  const [section, setSection] = useState<SettingsSection | null>(null)

  useEffect(() => {
    const fromAddress = takeSettingsFromAddress(window.location, window.history)
    if (fromAddress) setSection(fromAddress)
  }, [])

  const open = useCallback((next: SettingsSection = 'profile') => setSection(next), [])
  const close = useCallback(() => setSection(null), [])
  const value = useMemo(() => ({ section, open, close }), [section, open, close])

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext)
  if (!value) throw new Error('useSettings must be used inside ProductShell')
  return value
}
