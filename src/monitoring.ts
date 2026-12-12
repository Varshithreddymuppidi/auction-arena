import { createElement, useEffect, useState } from 'react'
import type { ReactNode } from 'react'

declare const __POSTHOG_KEY__: string
declare const __POSTHOG_HOST__: string
declare const __SENTRY_DSN__: string

const posthogKey = typeof __POSTHOG_KEY__ === 'string' ? __POSTHOG_KEY__ : ''
const posthogHost = typeof __POSTHOG_HOST__ === 'string' ? __POSTHOG_HOST__ : ''
const sentryDsn = typeof __SENTRY_DSN__ === 'string' ? __SENTRY_DSN__ : ''

// The SDKs are loaded lazily (dynamic import) so the main bundle stays lean
// on mobile, and so an unset key downloads nothing at all. All entry points
// fail closed: monitoring problems must never break joining or playing.
type PosthogModule = typeof import('posthog-js')['default']
type SentryModule = typeof import('@sentry/react')

let posthog: PosthogModule | null = null
let sentryPromise: Promise<SentryModule> | null = null

function loadSentry(): Promise<SentryModule> {
  sentryPromise ??= import('@sentry/react')
  return sentryPromise
}

export function initializeMonitoring() {
  if (posthogKey) {
    void import('posthog-js')
      .then(mod => {
        posthog = mod.default
        posthog.init(posthogKey, {
          api_host: posthogHost || 'https://us.i.posthog.com',
          autocapture: true,
          capture_pageview: true,
          capture_performance: true,
        })
      })
      .catch(() => { /* Monitoring must never interfere with joining or playing an auction. */ })
  }
  if (sentryDsn) {
    void loadSentry()
      .then(Sentry => { Sentry.init({ dsn: sentryDsn }) })
      .catch(() => { /* Monitoring is optional and must fail closed. */ })
  }
}

export function trackEvent(event: string, properties?: Record<string, string | number | boolean>) {
  if (!posthogKey || !posthog) return
  try {
    posthog.capture(event, properties)
  } catch {
    // Ad blockers, unavailable SDK transport, or privacy settings are harmless.
  }
}

export function MonitoringBoundary({ children }: { children: ReactNode }) {
  const [Sentry, setSentry] = useState<SentryModule | null>(null)
  useEffect(() => {
    if (!sentryDsn) return
    let cancelled = false
    loadSentry()
      .then(mod => { if (!cancelled) setSentry(mod) })
      .catch(() => { /* Render unwrapped instead of crashing. */ })
    return () => { cancelled = true }
  }, [])
  if (!Sentry) return children
  return createElement(Sentry.ErrorBoundary, {
    fallback: createElement('div', { role: 'alert' }, 'The app hit an unexpected error. Please reload the page.'),
  }, children)
}
