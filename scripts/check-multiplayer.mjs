// Three isolated browser contexts against the real HTTP and WebSocket server.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createAuctionServer } from '../server/index.ts'
import { getAuctionAnalytics } from '../src/domain/auction.ts'
import { rankMeme } from '../src/domain/rankMemes.ts'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch()
const { server, manager } = createAuctionServer()
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + server.address().port
const errors = []

async function session(width) {
  const page = await browser.newPage({ viewport: { width, height: 850 } })
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error))
  await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort())
  return page
}

async function until(predicate) {
  for (let i = 0; i < 250; i++) {
    if (await predicate()) return
    await delay(50)
  }
  throw Error('Timed out: ' + predicate)
}

try {
  const clients = await Promise.all([session(1280), session(320), session(390)])
  const [host, guest, other] = clients
  await host.goto(origin)
  await host.fill('.entry-form input', 'Host')
  await host.click('.entry-form button[type=submit]')
  await host.waitForSelector('.franchise-card')
  const room = [...manager.rooms.values()][0]
  await Promise.all(clients.map(async (page, i) => {
    if (i) {
      await page.goto(origin + '/?room=' + room.state.roomCode)
      await page.click('.entry-form button[type=submit]')
      await page.fill('.name-step-section input', 'LongParticipantNameHere' + i)
      await page.click('.setup-footer .start-cta')
    }
    await page.locator('.franchise-card').nth(i).click()
    for (let step = 0; step < (i ? 2 : 4); step++) await page.click('.setup-footer .start-cta')
  }))
  const teams = await Promise.all(clients.map(async page => {
    const id = await page.evaluate(() => localStorage.getItem('auction_arena_client_id'))
    return room.state.participants.find(p => p.id === id).teamId
  }))
  assert.equal(new Set(teams).size, 3)
  assert(teams.every(Boolean))
  await host.getByText('Start Auction', { exact: true }).click()
  await until(() => room.state.introduction)
  // Shorten only this test room after normal start validation.
  room.state.players = room.state.players.slice(0, 3)
  await until(() => !room.state.introduction)
  await Promise.all(clients.map(p => p.waitForSelector('.pass-button:enabled')))
  console.log('Timers visible', await Promise.all(clients.map(p => p.isVisible('.timer-block'))))
  for (const page of [guest, other]) {
    assert.equal(await page.locator('.host-live-controls, [aria-label="Pause auction"]').count(), 0)
  }
  async function clocks() {
    await until(async () => {
      const readings = await Promise.all(clients.map(p => p.evaluate(() => {
        const label = document.querySelector('.timer-caption b')
        const bar = document.querySelector('.timer-track i')
        return [parseInt(label?.textContent), parseFloat(bar?.style.width), !!bar?.getClientRects().length]
      })))
      return readings.every(([seconds, percent, visible]) => visible && seconds === room.state.seconds &&
        Math.abs(percent - 100 * seconds / room.state.maxSeconds) < 0.01)
    })
  }
  await clocks()
  await guest.click('.auction-mobile-tabs button:nth-child(2)')
  await guest.waitForSelector('.sticky-bid-info i')
  await host.click('.pass-button')
  await until(() => room.state.passedTeamIds.length === 1)
  await guest.click('.pass-action')
  await guest.click('.auction-mobile-tabs button:first-child')
  await until(() => room.state.passedTeamIds.length === 2)
  assert.deepEqual(room.state.passedTeamIds, teams.slice(0, 2))
  console.log('Host and guest passed independently')
  await other.click('.bid-button')
  await until(() => room.state.leaderId === teams[2])
  await clocks()
  await host.click('[aria-label="Pause auction"]')
  await until(() => room.state.phase === 'paused')
  const frozen = room.state.seconds
  await guest.reload()
  await guest.waitForSelector('.bid-console')
  assert(await guest.isDisabled('.pass-button'))
  await delay(1100)
  assert.equal(room.state.seconds, frozen)
  await clocks()
  await other.setViewportSize({ width: 1280, height: 850 })
  await clocks()
  await host.click('[aria-label="Resume auction"]')
  await until(() => room.state.seconds < frozen)
  await clocks()
  await until(() => room.state.lotIndex === 1 && room.state.phase === 'live')
  assert.deepEqual(room.state.passedTeamIds, [])
  await other.reload()
  await other.waitForSelector('.pass-button:enabled')
  await clocks()
  await guest.click('.bid-button')
  await until(() => room.state.leaderId === teams[1])
  await host.click('.pass-button')
  await other.press('.pass-button', 'Enter')
  await until(() => room.state.lotIndex === 2 && room.state.phase === 'live')
  assert.equal(room.state.results[1].soldTo, teams[1])
  await host.click('.bid-button')
  await until(() => room.state.leaderId === teams[0])
  await guest.click('.pass-button')
  await other.click('.pass-button')
  await other.setViewportSize({ width: 390, height: 850 })
  await other.keyboard.press('a')
  await other.waitForSelector('.all-squads-overlay')
  await until(() => room.state.phase === 'complete')
  const reports = getAuctionAnalytics(room.state).teams
  assert.equal(reports.length, 3)
  const rankings = []
  for (const [i, page] of clients.entries()) {
    await page.waitForSelector('.reaction-score')
    const rank = reports.findIndex(r => r.team.id === teams[i]) + 1
    console.log('Client', i, await page.innerText('.reaction-score'), 'overlay', await page.isVisible('.all-squads-overlay'))
    assert.equal(await page.isVisible('.all-squads-overlay'), false)
    assert.equal(await page.innerText('.reaction-score strong'), '#' + rank)
    assert((await page.innerText('.reaction-score')).includes(reports[rank - 1].averageRating + ' avg'))
    assert.equal(await page.innerText('.reaction-poster span'), rankMeme(rank, 3).caption)
    const cards = page.locator('.final-team-card')
    assert.equal(await cards.count(), 3)
    rankings.push(await cards.allTextContents())
    for (const [j, report] of reports.entries()) {
      const card = cards.nth(j)
      assert((await card.textContent()).includes(report.ownerName))
      const roster = card.locator('.final-roster > div')
      assert.equal(await roster.count(), report.team.players.length)
      for (const [k, player] of report.team.players.entries()) {
        assert.equal(await roster.nth(k).locator('b').innerText(), player.name)
        const price = await roster.nth(k).locator('small').innerText()
        assert.equal(parseFloat(price.slice(1)), player.purchasePrice)
      }
    }
  }
  assert.deepEqual(rankings[0], rankings[1])
  assert.deepEqual(rankings[0], rankings[2])
  await guest.reload()
  await guest.waitForSelector('.reaction-score')
  assert.equal(await guest.innerText('.reaction-info h2 + p'), 'LongParticipantNameHere1')
  assert.deepEqual(await guest.locator('.final-team-card').allTextContents(), rankings[0])
  await guest.click('[aria-controls="reaction-board"]')
  for (const width of [320, 360, 375, 390, 414]) {
    await guest.setViewportSize({ width, height: 810 })
    const clipped = await guest.evaluate(() => [...document.querySelectorAll('.complete-shell, .final-team-card, .final-team-card header b, .final-roster, .final-roster > div, #reaction-board button')]
      .filter(el => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > innerWidth + 1)
      .map(el => el.className || el.tagName))
    console.log(width, 'clipped', clipped)
    assert.deepEqual(clipped, [])
  }
  assert.deepEqual(errors, [])
  console.log('Multi-client checks finished')
} finally {
  await browser.close()
  server.close()
}
