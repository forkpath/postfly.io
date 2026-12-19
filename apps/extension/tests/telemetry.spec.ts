import { afterEach, describe, expect, it, vi } from 'vitest'

const sentry = vi.hoisted(() => ({ init: vi.fn(), getClient: vi.fn(() => undefined) }))
vi.mock('@sentry/browser', () => sentry)

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
  sentry.init.mockClear()
})

describe('@m1.3 usage statistics and error reports per package', () => {
  it('starts error reporting in the Chromium packages when an address is configured', async () => {
    vi.stubEnv('VITE_SENTRY_EXTENSION_DSN', 'https://key@errors.example.test/1')
    const { sentryMonitoringAdapter } = await import('~/lib/monitoring/sentry')

    sentryMonitoringAdapter.initialize()

    expect(sentry.init).toHaveBeenCalledTimes(1)
    expect((await import('~/lib/telemetry')).TELEMETRY_ENABLED).toBe(true)
  })

  it('sends nothing from the Firefox package, even with an address configured', async () => {
    vi.stubEnv('FIREFOX', 'true')
    vi.stubEnv('VITE_SENTRY_EXTENSION_DSN', 'https://key@errors.example.test/1')
    const { sentryMonitoringAdapter } = await import('~/lib/monitoring/sentry')

    sentryMonitoringAdapter.initialize()

    expect(sentry.init).not.toHaveBeenCalled()
    expect((await import('~/lib/telemetry')).TELEMETRY_ENABLED).toBe(false)
  })
})
