declare const __POSTHOG_KEY__: string
declare const __POSTHOG_HOST__: string

const key = typeof __POSTHOG_KEY__ === 'string' ? __POSTHOG_KEY__ : ''
const host = (typeof __POSTHOG_HOST__ === 'string' && __POSTHOG_HOST__ || 'https://us.i.posthog.com').replace(/\/$/, '')
export const configured = !!key && ['https://us.i.posthog.com', 'https://eu.i.posthog.com'].includes(host)
const consentKey = 'arena.analytics.optIn.v1'
const visitorKey = 'arena.analytics.visitor.v1'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
let visit: { id: string; started: number; session: string } | undefined

export function hasConsent() {
  try { return configured && localStorage.getItem(consentKey) === 'yes' }
  catch { return false }
}

export function acquisition(referrer: string) {
  if (!referrer) return 'direct'
  try {
    const domain = new URL(referrer).hostname
    if (/(^|\.)(google\.com|google\.co\.in|bing\.com|duckduckgo\.com)$/.test(domain)) return 'search'
    if (/(^|\.)(instagram\.com|facebook\.com|x\.com|t\.co|whatsapp\.com)$/.test(domain)) return 'social'
  } catch { return 'unknown' }
  return 'referral'
}

const events = ['room_created', 'room_joined', 'room_join_failed', 'room_left', 'connection_failed',
  'unexpected_disconnect', 'auction_started', 'auction_completed'] as const
type EventName = typeof events[number]

// Never merge a caller-supplied object into a network payload.
export function eventProperties(event: EventName, participants?: number) {
  if (!events.includes(event)) return null
  if (event === 'auction_started' || event === 'auction_completed') {
    if (participants === undefined || !Number.isInteger(participants) || participants < 0 || participants > 10) return null
    return { participants }
  }
  return {}
}

// Explicit PostHog Capture API requests avoid SDK autocapture, replay, remote
// configuration, cookies and ambient URL/referrer enrichment.
function capture(event: EventName | '$pageview' | 'visit_ended', properties: Record<string, unknown>) {
  if (!visit || !hasConsent()) return
  try {
    void fetch(host + '/i/v0/e/', {
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', keepalive: true,
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ api_key: key, event, distinct_id: visit.id,
        properties: { ...properties, visit_id: visit.session, $process_person_profile: false } }),
    }).catch(() => {})
  } catch { /* Blocked requests never affect play. */ }
}

export function trackEvent(event: EventName, participants?: number) {
  const properties = eventProperties(event, participants)
  if (properties) capture(event, properties)
}

export function startVisit() {
  if (visit || !hasConsent()) return
  try {
    const stored = localStorage.getItem(visitorKey)
    const returning = stored !== null && uuid.test(stored)
    const id = returning ? stored : crypto.randomUUID()
    localStorage.setItem(visitorKey, id)
    visit = { id, started: Date.now(), session: crypto.randomUUID() }
    capture('$pageview', {
      $pathname: '/', returning, source: acquisition(document.referrer),
      device: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
    })
  } catch { visit = undefined }
}

export function setConsent(enabled: boolean) {
  if (!configured) return false
  if (enabled && visit && hasConsent()) return true
  visit = undefined
  try {
    localStorage.setItem(consentKey, enabled ? 'yes' : 'no')
    if (enabled) startVisit()
    else localStorage.removeItem(visitorKey)
    return true
  } catch { return false }
}

export function initializeAnalytics() {
  if (!configured) return
  startVisit()
  window.addEventListener('pagehide', () => {
    if (visit) capture('visit_ended', { duration_seconds: Math.max(0, Math.round((Date.now() - visit.started) / 1000)) })
    visit = undefined
  })
  window.addEventListener('pageshow', startVisit)
  window.addEventListener('storage', e => {
    if (e.key === consentKey || e.key === null) {
      if (!hasConsent()) visit = undefined
      else startVisit()
    }
  })
}

export function connectionEvents(joinAttempt: boolean, createAttempt: boolean, emit = trackEvent) {
  let awaitingJoin = joinAttempt
  let awaitingCreate = createAttempt
  return {
    accepted() {
      if (awaitingJoin) emit('room_joined')
      else if (awaitingCreate) emit('room_created')
      awaitingJoin = awaitingCreate = false
    },
    rejected() {
      if (awaitingJoin) emit('room_join_failed')
      awaitingJoin = awaitingCreate = false
    },
    closed(connected: boolean) {
      if (awaitingJoin) emit('room_join_failed')
      awaitingJoin = awaitingCreate = false
      emit(connected ? 'unexpected_disconnect' : 'connection_failed')
    },
  }
}
