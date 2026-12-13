// Run after a build. Node measures its own CPU (server + driver), not Chromium CPU.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createAuctionServer } from '../server/index.ts'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch()
const { server, manager, wss } = createAuctionServer()
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
const origin = 'http://127.0.0.1:' + server.address().port
const memory = () => {
  const { rss, heapUsed } = process.memoryUsage()
  return { rssMiB: +(rss/1048576).toFixed(1), heapMiB: +(heapUsed/1048576).toFixed(1) }
}
const frames = []
const arrivals = []
wss.on('connection', socket => {
  // Record arrival order before the production handler without logging credentials.
  socket.prependListener('message', data => {
    if (JSON.parse(data.toString()).type !== 'BID') return
    const {roomCode,clientId} = manager.socketMeta.get(socket)
    const state = manager.getRoomState(roomCode)
    const team = state.participants.find(p => p.id === clientId).teamId
    arrivals.push({team, leading: state.leaderId === team})
  })
  const send = socket.send.bind(socket)
  socket.send = (data,...args) => {
    if (/^\{"type":"(ROOM_STATE|CLOCK)"/.test(data)) frames.push(Buffer.byteLength(data))
    return send(data,...args)
  }
})
async function pageForTest(slow) {
  const page = await browser.newPage({viewport:{width:375,height:812}})
  await page.route('**/*',r => r.request().url().startsWith(origin) ? r.continue() : r.abort())
  if (slow) {
    const session = await page.context().newCDPSession(page)
    await session.send('Network.enable')
    await session.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:90000})
  }
  await page.addInitScript(() => {
    window.commits = []
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true, inject: () => 1, onCommitFiberUnmount() {},
      onCommitFiberRoot(_,root) {
        let functions = 0
        function visit(node) {
          if (!node) return
          if (typeof node.type === 'function' && (node.flags & 1)) functions++
          visit(node.child)
          visit(node.sibling)
        }
        visit(root.current)
        window.commits.push(functions)
      },
    }
  })
  await page.goto(origin)
  await page.waitForSelector('.entry-form')
  await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0)
  console.log(slow ? 'throttled' : 'local', await page.evaluate(() => ({
    fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime,
    load: Math.round(performance.getEntriesByType('navigation')[0].loadEventEnd),
  })))
  return page
}
try {
  console.log('Before',memory())
  for(const slow of [false,false,false,true]) await (await pageForTest(slow)).close()
  const host = await pageForTest(false)
  await host.fill('.entry-form input','Host')
  await host.click('.entry-form button[type=submit]')
  await host.locator('.franchise-card').first().click()
  for(let i=0;i<4;i++) await host.click('.setup-footer .start-cta')
  const first = [...manager.rooms.values()][0]
  const driver = await browser.newPage()
  await driver.goto(origin+'/robots.txt')
  await driver.evaluate(async code => {
    window.clients = []
    async function connect(roomCode,i) {
      const ws = new WebSocket(location.origin.replace('http','ws')+'/ws')
      window.clients.push(ws)
      const clientId = 'audit-'+window.clients.length
      return new Promise(resolve => {
        ws.onopen = () => ws.send(JSON.stringify({type:roomCode?'JOIN_ROOM':'CREATE_ROOM',clientId,name:clientId,roomCode,clockUpdates:true}))
        let sent = false
        ws.onmessage = ({data}) => {
          const {state} = JSON.parse(data)
          if(!state || sent) return
          sent = true
          ws.send(JSON.stringify({type:'SELECT_TEAM',teamId:state.teams[i].id}))
          resolve(state.roomCode)
        }
      })
    }
    for(let i=1;i<5;i++) await connect(code,i)
    const second = await connect(null,0)
    for(let i=1;i<10;i++) await connect(second,i)
  },first.state.roomCode)
  await delay(500)
  assert.equal(wss.clients.size,15)
  await host.getByText('Start Auction',{exact:true}).click()
  await driver.evaluate(() => window.clients[4].send(JSON.stringify({type:'START'})))
  await host.waitForSelector('.pass-button:enabled')
  await delay(200)
  assert([...manager.rooms.values()].every(r=>r.state.phase==='live' && !r.state.introduction))
  await host.evaluate(()=>window.commits=[])
  frames.length=0
  const start=performance.now()
  const cpu=process.cpuUsage()
  await delay(5050)
  const used=process.cpuUsage(cpu)
  console.log('Ticks', {elapsedMs:Math.round(performance.now()-start),cpuMs:(used.user+used.system)/1000,
    count:frames.length, min:Math.min(...frames),max:Math.max(...frames),bytes:frames.reduce((a,b)=>a+b,0),...memory()})
  console.log('React function renders by commit',await host.evaluate(()=>window.commits))
  frames.length=0
  await driver.evaluate(()=> {
    for(let i=0;i<12;i++) {
      window.clients[4+i%10].send(JSON.stringify({type:'BID',lotId:1}))
    }
  })
  await delay(1000)
  const second=[...manager.rooms.values()][1]
  console.log('Burst', second.state.bidHistory.length, 'outgoing frames incl ticks',frames.length, memory())
  const bids = second.state.bidHistory
  console.log('Arrival order',arrivals.map(a => a.team + (a.leading ? '(already leading)' : '')).join(' '))
  assert.equal(arrivals.length,12)
  assert.deepEqual(bids.map(b => b.teamId), arrivals.filter(a => !a.leading).map(a => a.team))
  assert.equal(new Set(bids.map(b=>b.amount)).size,bids.length)
  assert(bids.every((b,i) => !i || (b.teamId !== bids[i-1].teamId && b.amount > bids[i-1].amount)))
  await browser.close()
  await delay(500)
  assert.equal(wss.clients.size,0)
  for(const r of manager.rooms.values()) {
    assert.equal(r.sockets.size,0)
    r.lastActivityAt -= 7*3600000
  }
  manager.pruneIdleRooms()
  assert.equal(manager.rooms.size,0)
  console.log('After simulated idle expiry',memory())
} finally {
  await browser.close()
  manager.dispose()
  server.close()
}
