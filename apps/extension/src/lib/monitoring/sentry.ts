import type { MonitoringExtensionAdapter } from '@libs/monitoring'

import * as Sentry from '@sentry/browser'

import { TELEMETRY_ENABLED } from '~/lib/telemetry'

export const sentryMonitoringAdapter: MonitoringExtensionAdapter = {
  captureException: exception => {
    Sentry.captureException(exception)
  },
  identify: user => {
    Sentry.setUser(user)
  },
  initialize: () => {
    if (Sentry.getClient()) return

    const dsn = TELEMETRY_ENABLED ? (import.meta.env.VITE_SENTRY_EXTENSION_DSN as string | undefined) : undefined
    if (!dsn) return

    Sentry.init({
      dsn,
      environment: (import.meta.env.VITE_SENTRY_ENVIRONMENT as string) ?? 'development',
      integrations: [],
      tracesSampleRate: 1.0,
      replaysSessionSampleRate: 0.1,
      replaysOnErrorSampleRate: 1.0,
      sendDefaultPii: true
    })
  }
}
