import { useEffect, useState } from 'react'
import { configured, hasConsent, setConsent } from '../analytics.ts'
import { publicRoutes } from '../domain/publicRoutes.ts'

export function PublicFooter() {
  const [enabled, setEnabled] = useState(hasConsent)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!configured) return
    const sync = () => setEnabled(hasConsent())
    window.addEventListener('storage', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [])
  return <footer className="site-footer">
    {configured && <div>
      <label style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, gap: 8 }}>
        <input type="checkbox" checked={enabled} onChange={e => {
          setFailed(!setConsent(e.target.checked))
          setEnabled(hasConsent())
        }} />
        Allow optional PostHog analytics on this browser
      </label>
      <p>Save a random ID to measure visits and auction activity. Uncheck to stop and remove it. <a href="/privacy">Privacy</a></p>
      {failed && <p role="status">Could not save your choice. Check browser storage settings.</p>}
    </div>}
    <nav aria-label="Auction Arena information">
      {Object.entries(publicRoutes).map(([slug, label]) => <a key={slug} href={'/' + slug}>{label}</a>)}
    </nav>
  </footer>
}
