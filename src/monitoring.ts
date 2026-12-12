import posthog from 'posthog-js'
import * as Sentry from '@sentry/react'
import { createElement } from 'react'
import type { ReactNode } from 'react'

declare const __POSTHOG_KEY__: string
declare const __POSTHOG_HOST__: string
declare const __SENTRY_DSN__: string

const posthogKey = typeof __POSTHOG_KEY__ === 'string' ? __POSTHOG_KEY__ : ''
const posthogHost = typeof __POSTHOG_HOST__ === 'string' ? __POSTHOG_HOST__ : ''
const sentryDsn = typeof __SENTRY_DSN__ === 'string' ? __SENTRY_DSN__ : ''

export function initializeMonitoring() {
  if (posthogKey) {
    try {
      posthog.init(posthogKey, {
        api_host: posthogHost || 'https://us.i.posthog.com',
        autocapture: true,
        capture_pageview: true,
        capture_performance: true,
      })
    } catch {
      // Monitoring must never interfere with joining or playing an auction.
    }
  }
  if (sentryDsn) {
    try {
      Sentry.init({ dsn: sentryDsn })
    } catch {
      // Monitoring is optional and must fail closed.
    }
  }
}

export function trackEvent(event: string, properties?: Record<string, string | number | boolean>) {
  if (!posthogKey) return
  try {
    posthog.capture(event, properties)
  } catch {
    // Ad blockers, unavailable SDK transport, or privacy settings are harmless.
  }
}

export function MonitoringBoundary({ children }: { children: ReactNode }) {
  if (!sentryDsn) return children
  return createElement(Sentry.ErrorBoundary, {
    fallback: createElement('div', { role: 'alert' }, 'The app hit an unexpected error. Please reload the page.'),
  }, children)
}
