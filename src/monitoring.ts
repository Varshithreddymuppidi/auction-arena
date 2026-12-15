import { Component, createElement, type ReactNode } from 'react'

declare const __SENTRY_DSN__: string
const dsn = typeof __SENTRY_DSN__ === 'string' ? __SENTRY_DSN__ : ''
let reporter: Promise<typeof import('./browserErrors.ts') | undefined> | undefined

export function initializeMonitoring() {
  if (!dsn || reporter) return
  reporter = import('./browserErrors.ts').then(sentry => {
    sentry.initialize(dsn)
    return sentry
  }).catch(() => undefined)
}

// Keep the boundary stable while the SDK loads. Swapping wrappers would
// remount the app and disconnect an active multiplayer socket.
export class MonitoringBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error) {
    void reporter?.then(sentry => sentry?.captureException(error)).catch(() => {})
  }
  render() {
    return this.state.failed
      ? createElement('div', { role: 'alert' }, 'The app hit an unexpected error. Please reload the page.')
      : this.props.children
  }
}
