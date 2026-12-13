// Local-only production browser audit. Build first, then run with Playwright Chromium.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createAuctionServer } from '../server/index.ts'
import { canTeamBid, getAuctionAnalytics, isOverseasPlayer, roundMoney } from '../src/domain/auction.ts'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch()
const { server, manager } = createAuctionServer()
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + server.address().port
const errors = []
const widths = [320, 360, 375, 390, 414]
async function until(test, timeout = 30000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await test()) return
    await delay(50)
  }
  throw Error('Timed out ' + test)
}

async function onboard(n, mini = false) {
  const clients = await Promise.all(Array.from({ length: n }, async (_, i) => {
    const page = await browser.newPage({ viewport: { width: widths[i % 5], height: 850 } })
    page.on('pageerror', e => errors.push(e.message))
    await page.addInitScript(() => {
      const native = Object.getOwnPropertyDescriptor(WebSocket.prototype,'onmessage')
      Object.defineProperty(WebSocket.prototype,'onmessage', {
        ...native,
        set(callback) {
          native.set.call(this, event => {
            const deliver = () => callback.call(this, event)
            if (window.lag) setTimeout(deliver, window.lag)
            else deliver()
          })
        },
      })
      // Delay one outbound action on demand without changing the production server.
      const send = WebSocket.prototype.send
      WebSocket.prototype.send = function (data) {
        const type = JSON.parse(data).type
        if (type === window.hold) {
          window.release = () => send.call(this, data)
          window.hold = null
          return
        }
        return send.call(this, data)
      }
    })
    await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort())
    return page
  }))
  const host = clients[0]
  await host.goto(origin)
  await host.fill('.entry-form input', 'Manager 0')
  await host.click('.entry-form button[type=submit]')
  await host.waitForSelector('.franchise-card')
  const room = manager.rooms.get(new URL(host.url()).searchParams.get('room'))
  const teams = mini ? ['gt','rr','rcb'] : room.state.teams.slice(0,n).map(t => t.id)
  const pick = (page, id) => page.locator('.franchise-card').nth(room.state.teams.findIndex(t => t.id === id))
  await pick(host, teams[0]).click()
  await host.click('.setup-footer .start-cta')
  if (mini) {
    await host.getByText('Mini Auction 2027', { exact: true }).first().click()
    await until(() => room.state.mode === 'mini-2027')
  }
  await host.click('.setup-footer .start-cta')
  await host.click('.setup-footer .start-cta')
  await host.click('.setup-footer .start-cta')
  await Promise.all(clients.slice(1).map(async (page, index) => {
    const i = index + 1
    await page.goto(i % 2 ? origin + '/?room=' + room.state.roomCode : origin)
    if (!(i % 2)) {
      await page.getByText('Join Room', { exact: true }).first().click()
      await page.fill('.code-input', room.state.roomCode)
    }
    await page.click('.entry-form button[type=submit]')
    await page.fill('.name-step-section input', 'Manager ' + i)
    await page.click('.setup-footer .start-cta')
    assert(await pick(page, teams[0]).isDisabled())
    await pick(page, teams[i]).click()
    await page.click('.setup-footer .start-cta')
    await page.click('.setup-footer .start-cta')
  }))
  assert.equal(new Set(room.state.participants.map(p => p.teamId)).size, n)
  for (const [i,id] of teams.entries()) assert.equal(room.state.participants.find(p => p.teamId === id).name, 'Manager ' + i)
  console.log('Onboarded', n, room.state.mode, room.state.players.length)
  return { clients, host, room, teams }
}

async function completeMini() {
  const { clients, host, room, teams } = await onboard(3, true)
  const start = Date.now()
  const initial = room.state.teams
  assert.equal(room.state.players.length, 282)
  await host.getByText('Start Auction', { exact: true }).click()
  await until(() => room.state.phase === 'live')
  while (room.state.phase !== 'complete') {
    await until(() => room.state.phase === 'complete' || (room.state.phase === 'live' && !room.state.introduction))
    const s = room.state
    if (s.phase === 'complete') break
    const order = teams.map((_, i) => (i + s.lotIndex) % teams.length)
    const buyer = order.find(i => canTeamBid(s, teams[i]))
    if (buyer !== undefined) {
      await clients[buyer].click('.bid-button')
      await until(() => room.state.leaderId === teams[buyer])
    }
    const passers = order.filter(i => i !== buyer)
    for (const i of passers) {
      if (room.state.phase !== 'live') break
      await clients[i].click('.pass-button')
      await until(() => room.state.phase === 'result' || room.state.passedTeamIds.includes(teams[i]))
    }
    await until(() => room.state.lotIndex > s.lotIndex)
    const result = room.state.results.at(-1)
    assert.equal(result.soldTo, teams[buyer] ?? null)
    if (s.lotIndex % 5 === 0) console.log('Settled', room.state.lotIndex, result.player.set)
  }
  const reports = getAuctionAnalytics(room.state).teams
  assert.equal(reports.length, 3)
  for (const [index, {team}] of reports.entries()) {
    const sales = room.state.results.filter(r => r.soldTo === team.id)
    const before = initial.find(t => t.id === team.id)
    assert.equal(team.players.length, before.players.length + sales.length)
    assert.equal(roundMoney(team.remaining), roundMoney(before.remaining - sales.reduce((n,r) => n + r.price, 0)))
    assert(team.remaining >= 0 && team.players.length <= team.maxSquad)
    assert(team.players.filter(isOverseasPlayer).length <= team.maxOverseas)
    assert.equal(new Set(team.players.map(p => p.id)).size, team.players.length)
    const page = clients[teams.indexOf(team.id)]
    await page.waitForSelector('.reaction-score')
    assert.equal(await page.innerText('.reaction-score strong'), '#' + (index + 1))
    assert.equal(await page.locator('.final-team-card').nth(index).locator('.final-roster > div').count(), team.players.length)
  }
  const tables = await Promise.all(clients.map(p => p.locator('.final-team-card').allTextContents()))
  assert.deepEqual(tables[0], tables[1])
  assert.deepEqual(tables[0], tables[2])
  console.log('Completed Mini', Date.now()-start, room.state.results.length, room.state.results.filter(r => r.soldTo).length,
    reports.map(r => [r.team.id,r.team.players.length,r.team.remaining,r.averageRating]))
}

async function parallel() {
  const small = await onboard(5)
  const large = await onboard(10)
  const rooms = [small, large]
  const started = performance.now()
  for (const {room, clients} of rooms) {
    let previous = ''
    const trace = setInterval(() => {
      const s = room.state
      const marker = [s.lotIndex, s.phase, !!s.introduction, s.secondChanceStarted].join('/')
      if (marker === previous) return
      previous = marker
      const last = s.results.at(-1)
      console.log(clients.length, Math.round(performance.now() - started), marker,
        s.players[s.lotIndex]?.id, last?.player.id, last?.soldTo)
      if (s.phase === 'complete') clearInterval(trace)
    }, 50)
    trace.unref()
  }
  await Promise.all(rooms.map(({host}) => host.getByText('Start Auction',{exact:true}).click()))
  await until(() => rooms.every(({room}) => room.state.introduction))
  // Keep two lots in these concurrency fixtures. First is passed, then reappears.
  for (const {room} of rooms) room.state.players = room.state.players.slice(0,2)
  await until(() => rooms.every(({room}) => !room.state.introduction))
  await Promise.all(rooms.map(async ({clients,room,host}) => {
    await Promise.all(clients.map(page => page.waitForSelector('.pass-button:enabled')))
    await host.click('[aria-label="Pause auction"]')
    await until(() => room.state.phase === 'paused')
    assert.equal(room.state.lotIndex, 0, 'Opening clock expired before the navigation check')
    await Promise.all(clients.map(async (p,i) => {
      await until(async () => parseInt(await p.innerText('.timer-caption b')) === room.state.seconds)
      if (i) assert.equal(await p.locator('.host-live-controls').count(), 0)
      if (i < 5) {
        for (const tab of [1,2,3,0]) {
          await p.locator('.auction-mobile-tabs button').nth(tab).click()
          const button = p.locator(tab ? '.pass-action' : '.pass-button')
          const box = await button.boundingBox()
          assert(box && box.x >= 0 && box.x + box.width <= widths[i]+1 && box.y+box.height <= 851, 'Pass off screen '+i+' '+tab)
          assert(await p.isVisible(tab ? '.sticky-bid-info span' : '.timer-caption'))
          const player = p.locator(tab ? '.mobile-lot-player' : '.player-stage-card h1')
          assert(await player.isVisible())
          assert.equal(await player.textContent(), room.state.players[room.state.lotIndex].name)
          if (tab === 3 && i === 1) {
            const input = p.locator('.mobile-feed-chat input')
            await input.fill('Room size ' + clients.length)
            await input.press('Enter')
          }
        }
        assert(await p.isVisible('.player-stage-card'))
      }
    }))
    await until(() => room.state.messages.some(m => m.text === 'Room size '+clients.length))
    assert.equal(room.state.messages.filter(m => m.type === 'chat').length, 1)
    await host.click('[aria-label="Resume auction"]')
    await host.click('.pass-button')
    await until(() => room.state.passedTeamIds.length === 1)
    await Promise.all(clients.slice(1).map(p => p.click('.pass-button')))
    await until(() => room.state.phase === 'result')
    assert.equal(room.state.results[0].soldTo, null)
    assert.equal(room.state.lotIndex, 1)
    await until(() => room.state.phase === 'live')
    await Promise.all(clients.map((p,i) => p.click(i < 3 ? '.bid-button' : '.pass-button')))
    await until(() => room.state.bidHistory.length === 3)
    assert.equal(room.state.lotIndex, 1, 'Bids missed the second lot')
    await until(() => room.state.passedTeamIds.length === clients.length-3)
    assert.equal(new Set(room.state.bidHistory.map(b => b.teamId)).size,3)
    assert.equal(room.state.passedTeamIds.length, clients.length-3)
    const [first, second] = clients.slice(0,3).filter((_,i) => room.state.leaderId !== room.state.participants.find(p => p.name === 'Manager '+i).teamId)
    await first.evaluate(() => { window.hold = 'BID' })
    await first.click('.bid-button')
    await Promise.all([first, second].map(p => p.click('.pass-button')))
    await until(() => room.state.secondChanceStarted)
    console.log('Opening results', clients.length, room.state.results.map(r => [r.player.id,r.soldTo,r.price]))
    assert.equal(room.state.results.length, 2)
    assert(room.state.results[1].soldTo)
    const before = room.state.currentBid
    await first.evaluate(() => window.release())
    await delay(350)
    console.log('Delayed bid', clients.length, before, room.state.currentBid)
    assert.equal(room.state.currentBid, 0)
    await host.click('.bid-button')
    await until(() => room.state.currentBid > 0)
    await until(() => room.state.phase === 'complete')
    assert.equal(room.state.results.length, 3)
    assert.equal(room.state.results[0].player.id, room.state.results[2].player.id)
    assert.equal(room.state.results[2].soldTo, room.state.participants.find(p => p.isHost).teamId)
    const reports = getAuctionAnalytics(room.state).teams
    assert.equal(reports.length,clients.length)
    await Promise.all(clients.map(async (p,i) => {
      await p.waitForSelector('.reaction-score')
      const rank = reports.findIndex(r => r.ownerName === 'Manager '+i)+1
      assert.equal(await p.innerText('.reaction-score strong'), '#'+rank)
      assert.equal(await p.locator('.final-team-card').count(),clients.length)
      assert(await p.isVisible('.reaction-poster'))
    }))
    console.log('Finished parallel room', clients.length)
  }))
}

async function reliability() {
  const { clients, host, room, teams } = await onboard(3)
  const [,slow,peer] = clients
  await slow.evaluate(() => { window.lag = 450 })
  const participant = () => room.state.participants.find(p => p.teamId === teams[1])
  async function reconnect(phase) {
    assert.equal(room.state.phase,phase)
    const id = participant().id
    const [socket] = room.sockets.get(id)
    await slow.context().setOffline(true)
    socket.terminate()
    await until(() => !participant().connected)
    await delay(1800)
    await slow.context().setOffline(false)
    await until(() => participant().connected && room.sockets.get(id)?.size === 1)
    await until(async () => !(await slow.isVisible('.reconnect-banner')))
    assert.equal(participant().id,id)
    assert.equal(room.state.phase,phase)
    console.log('Reconnected',phase)
  }
  await host.getByText('Start Auction',{exact:true}).click()
  await until(() => room.state.introduction)
  room.state.players = room.state.players.slice(0,2)
  await slow.waitForSelector('.bid-button:enabled')
  await reconnect('live')
  await host.click('[aria-label="Pause auction"]')
  await slow.waitForSelector('.paused-banner')
  await reconnect('paused')
  await host.click('[aria-label="Resume auction"]')
  await slow.click('.bid-button')
  await until(() => room.state.leaderId === teams[1])
  await until(async () => await slow.isDisabled('.bid-button'))
  await Promise.all([host,peer].map(p => p.click('.pass-button')))
  await until(() => room.state.lotIndex === 1 && room.state.phase === 'live')
  await peer.reload()
  await peer.waitForSelector('.bid-button:enabled')
  await peer.click('.bid-button')
  await until(() => room.state.leaderId === teams[2])
  await host.click('.pass-button')
  await slow.click('.pass-button')
  await slow.waitForSelector('.reaction-score')
  await reconnect('complete')
  assert.equal(await slow.innerText('.reaction-info h2 + p'),'Manager 1')
  assert.equal(room.state.results.length,2)
  assert.deepEqual(room.state.results.map(r=>r.soldTo),teams.slice(1))
  await slow.reload()
  await slow.waitForSelector('.reaction-score')
  assert.deepEqual(await slow.locator('.final-team-card').allTextContents(),await host.locator('.final-team-card').allTextContents())
  console.log('Delayed delivery, offline and reload passed')
}

try {
  if (process.argv.includes('--network')) await reliability()
  else if (process.argv.includes('--parallel')) await parallel()
  else await completeMini()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  manager.dispose()
  server.close()
}
