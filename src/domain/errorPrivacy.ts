import type { ErrorEvent } from '@sentry/core'

// Rebuild from safe fields. Exception text, URL, headers, contexts, scope,
// breadcrumbs, stack paths, local variables and arbitrary tags never survive.
export function safeError(event: ErrorEvent): ErrorEvent {
  const exception = event.exception?.values?.[0]
  const type = exception?.type
  const category = type && ['TypeError', 'SyntaxError', 'RangeError', 'ReferenceError', 'URIError'].includes(type)
    ? type : 'Error'
  const frames = exception?.stacktrace?.frames?.slice(-12).map(frame => ({
    filename: 'application.js',
    lineno: Number.isSafeInteger(frame.lineno) ? frame.lineno : undefined,
    colno: Number.isSafeInteger(frame.colno) ? frame.colno : undefined,
  }))
  return {
    type: undefined,
    event_id: event.event_id && /^[a-f0-9]{32}$/i.test(event.event_id) ? event.event_id : undefined,
    environment: 'production',
    level: 'error',
    exception: { values: [{ type: category, value: 'Application error', stacktrace: { frames: frames ?? [] } }] },
  }
}

export const errorOptions = {
  sendDefaultPii: false,
  sendClientReports: false,
  maxBreadcrumbs: 0,
  beforeBreadcrumb: () => null,
  beforeSend: safeError,
  traceLifecycle: 'static' as const,
  beforeSendTransaction: () => null,
  tracePropagationTargets: [],
  enableLogs: false,
}
