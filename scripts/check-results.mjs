// Optional browser smoke test after npm run build. Requires Playwright Chromium.
import assert from 'node:assert/strict'
import { unlinkSync, writeFileSync } from 'node:fs'
import { createAuctionServer } from '../server/index.ts'
import { createInitialRoomState, getAuctionAnalytics } from '../src/domain/auction.ts'
import { rankMeme } from '../src/domain/rankMemes.ts'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch()
const { server } = createAuctionServer()
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + server.address().port
const fixture = new URL('../dist/memes/browser-test.webm', import.meta.url)
let fixtureCreated = false
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', error => errors.push(error))
  let requests = 0
  let clip
  await page.route('**/*', route => {
    const url = route.request().url()
    if (!url.startsWith(origin)) return route.abort()
    if (url.includes('/memes/')) {
      requests++
      if (fixtureCreated && url.endsWith('.webm')) return route.continue({ url: origin + '/memes/browser-test.webm' })
      return route.fulfill({ status: 404 })
    }
    return route.continue()
  })
  let state
  await page.routeWebSocket('**/ws', socket => socket.onMessage(raw => {
    const message = JSON.parse(raw)
    if (message.type !== 'CREATE_ROOM') return
    state = createInitialRoomState({ hostId: message.clientId, hostName: 'Test', mode: 'mini-2027' })
    state.phase = 'complete'
    state.participants = state.teams.map((team, i) => ({
      ...state.participants[0], id: i ? String(i) : message.clientId,
      name: i ? 'LongParticipantNameHere' : 'Test', teamId: team.id, isHost: !i,
    }))
    socket.send(JSON.stringify({ type: 'ROOM_STATE', state }))
  }))
  await page.goto(origin)
  assert.equal(requests, 0)
  await page.fill('.entry-form input', 'Test')
  await page.click('.entry-form button[type=submit]')
  await page.waitForSelector('.reaction-poster')
  await page.waitForSelector('.reactions video', { state: 'detached' })
  const rows = getAuctionAnalytics(state).teams
  const rank = rows.findIndex(row => row.ownerName === 'Test') + 1
  assert.equal(await page.innerText('.reaction-score strong'), '#' + rank)
  await page.evaluate(() => {
    window.shared = []
    Object.defineProperty(navigator, 'share', { value: async ({ text }) => window.shared.push(text) })
  })
  await page.getByText('Share result', { exact: true }).click()
  await page.getByText('Share result', { exact: true }).click()
  const shared = await page.evaluate(() => window.shared)
  assert.equal(shared.length, 2)
  assert.equal(shared[0], shared[1])
  assert(!shared[0].includes(state.roomCode) && !shared[0].includes('?room='))
  await page.click('[aria-controls="reaction-board"]')
  const entries = page.locator('#reaction-board button')
  assert.equal(await entries.count(), 10)
  for (const width of [320, 360, 375, 390, 414, 430, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at ' + width)
    if (width < 960) {
      assert(await page.evaluate(() => [...document.querySelectorAll('.final-roster')].every(roster =>
        roster.scrollHeight <= roster.clientHeight && roster.scrollWidth <= roster.clientWidth &&
        [...roster.querySelectorAll('b')].every(name =>
          name.getBoundingClientRect().right <= name.nextElementSibling.getBoundingClientRect().left))))
    }
  }
  await page.setViewportSize({ width: 360, height: 800 })
  for (let i = 0; i < rows.length; i++) {
    await entries.nth(i).click()
    await page.waitForSelector('.reactions video', { state: 'detached' })
    assert.equal(await page.innerText('.reaction-poster span'), rankMeme(i + 1, 10).caption)
  }
  // Make a short, silent test video in memory. No external media is requested.
  clip = Buffer.from(await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    const recorder = new MediaRecorder(canvas.captureStream(10), { mimeType: 'video/webm' })
    const data = new Promise(resolve => {
      recorder.ondataavailable = async event => resolve(Array.from(new Uint8Array(await event.data.arrayBuffer())))
    })
    recorder.start()
    for (let i = 0; i < 12; i++) {
      context.fillRect(i * 10, 0, 10, 10)
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    recorder.stop()
    return data
  }))
  // Exercise production streaming with the browser fixture, never overwrite a deployed clip.
  writeFileSync(fixture, clip, { flag: 'wx' })
  fixtureCreated = true
  const response = await fetch(origin + '/memes/browser-test.webm', { headers: { Range: 'bytes=0-15' } })
  assert.equal(response.status, 206)
  assert.equal(response.headers.get('content-type'), 'video/webm')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), clip.subarray(0, 16))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await entries.first().click()
  const video = page.locator('.reactions video')
  await video.waitFor()
  assert(await video.evaluate(el => el.muted && el.controls))
  assert(await video.evaluate(el => el.paused && !el.autoplay))
  await video.evaluate(el => { el.pause(); el.muted = false })
  await page.click('.reaction-replay')
  assert(await video.evaluate(el => !el.paused))
  await entries.nth(1).click()
  await video.waitFor()
  assert.equal(await video.count(), 1)
  assert(await video.evaluate(el => el.muted))
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log('Result layout, standings, fallback and playback passed')
} finally {
  await browser.close()
  server.close()
  if (fixtureCreated) unlinkSync(fixture)
}
