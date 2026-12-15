// Run against a temporary production build with the dummy settings in MONITORING-SETUP.md.
import assert from 'node:assert/strict'
import { createAuctionServer } from '../server/index.ts'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch()
const { server, manager } = createAuctionServer()
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + server.address().port
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } })
  page.setDefaultTimeout(8000)
  const events = []
  const errors = []
  await page.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin) return route.continue()
    if (url.hostname === 'errors.invalid') {
      errors.push(request.postData())
      return route.fulfill({ status: 200, body: '{}' })
    }
    if (url.hostname === 'us.i.posthog.com') {
      events.push({ body: request.postDataJSON(), referer: request.headers().referer })
      return route.abort()
    }
    return route.abort()
  })
  await page.goto(origin + '/?room=ABC123')
  const consent = page.getByRole('checkbox', { name: /optional PostHog/ })
  await consent.waitFor()
  assert.equal(events.length, 0)
  await consent.check()
  await page.waitForTimeout(200)
  assert.equal(events.length, 1)
  assert.equal(events[0].body.event, '$pageview')
  assert.equal(events[0].referer, undefined)
  assert.equal(events[0].body.properties.returning, false)
  await page.reload()
  await consent.waitFor()
  await page.waitForTimeout(500)
  const views = events.filter(e => e.body.event === '$pageview')
  assert.equal(views.length, 2)
  assert.equal(views[1].body.distinct_id, views[0].body.distinct_id)
  assert.equal(views[1].body.properties.returning, true)
  await page.evaluate(() => setTimeout(() => { throw new TypeError('private ABC123') }, 0))
  await page.waitForTimeout(1000)
  assert(errors.some(body => body?.includes('Application error')))
  assert(!JSON.stringify({ events, errors }).includes('ABC123'))
  await consent.uncheck()
  const count = events.length
  await page.reload()
  await consent.waitFor()
  assert.equal(events.length, count)
  assert.equal(await page.evaluate(() => localStorage.getItem('arena.analytics.visitor.v1')), null)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('Consent, blocked transport, returning visitor, sanitized error and withdrawal passed')
} finally {
  await browser.close()
  manager.dispose()
  server.close()
}
