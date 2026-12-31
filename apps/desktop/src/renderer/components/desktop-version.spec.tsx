// @vitest-environment jsdom
import type { UpdateState } from '~/shared/updates'

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DesktopVersion } from './desktop-version'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))

const idle: UpdateState = { status: 'idle', currentVersion: '1.4.0' }
let emit: (state: UpdateState) => void = () => undefined
const updates = {
  getState: vi.fn(),
  check: vi.fn(),
  download: vi.fn(),
  install: vi.fn(),
  onStateChange: vi.fn((callback: (state: UpdateState) => void) => {
    emit = callback
    return () => undefined
  })
}

beforeEach(() => {
  updates.getState.mockReset().mockResolvedValue(idle)
  updates.check.mockReset().mockResolvedValue({ ...idle, status: 'not-available' })
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { updates }
})
afterEach(cleanup)

describe('desktop version line in Settings', () => {
  it('shows the installed version and checks for a new one on request', async () => {
    render(<DesktopVersion />)
    await waitFor(() =>
      expect(screen.getByTestId('desktop-version').textContent).toBe('desktopUpdates.current {"version":"1.4.0"}')
    )
    expect(screen.getByTestId('desktop-version-status').textContent).toBe('desktopUpdates.states.idle')
    fireEvent.click(screen.getByTestId('desktop-version-check'))
    await waitFor(() =>
      expect(screen.getByTestId('desktop-version-status').textContent).toBe('desktopUpdates.states.not-available')
    )
    expect(updates.check).toHaveBeenCalledTimes(1)
  })

  it('follows the updater while it works and cannot be asked twice', async () => {
    render(<DesktopVersion />)
    await waitFor(() => expect(updates.getState).toHaveBeenCalled())
    act(() => emit({ ...idle, status: 'checking' }))
    expect(screen.getByTestId('desktop-version-status').textContent).toBe('desktopUpdates.states.checking')
    expect((screen.getByTestId('desktop-version-check') as HTMLButtonElement).disabled).toBe(true)
  })

  it('says so when the build has no updates or the updater cannot be reached', async () => {
    updates.getState.mockResolvedValue({ status: 'unconfigured', currentVersion: '1.4.0' })
    render(<DesktopVersion />)
    await waitFor(() =>
      expect(screen.getByTestId('desktop-version-status').textContent).toBe('desktopUpdates.states.unconfigured')
    )
    expect((screen.getByTestId('desktop-version-check') as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    updates.getState.mockResolvedValue(idle)
    updates.check.mockRejectedValue(new Error('bridge'))
    render(<DesktopVersion />)
    await waitFor(() => expect(screen.getByTestId('desktop-version').textContent).toContain('1.4.0'))
    fireEvent.click(screen.getByTestId('desktop-version-check'))
    await waitFor(() =>
      expect(screen.getByTestId('desktop-version-status').textContent).toBe('desktopUpdates.bridgeError')
    )
  })
})
