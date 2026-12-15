import { afterEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { createAuctionServer } from '../server/index.ts'
import { ServerTelemetry } from '../server/telemetry.ts'

describe('ServerTelemetry counters', () => {
  it('tracks connections, matches, and a 5s rolling message rate', () => {
    const telemetry = new ServerTelemetry()
    telemetry.connectionOpened()
    telemetry.connectionOpened()
    telemetry.matchCompleted()
    for (let i = 0; i < 10; i += 1) telemetry.messageReceived()
    expect(telemetry.totalConnections).toBe(2)
    expect(telemetry.matchesCompleted).toBe(1)
    // 10 messages inside the 5s window, averaged over the window.
    expect(telemetry.messagesPerSecond()).toBe(2)
    const snapshot = telemetry.snapshot(3, 2)
    expect(snapshot).toMatchObject({ totalConnections: 2, activePlayers: 3, activeRooms: 2, matchesCompleted: 1 })
    expect(typeof snapshot.memoryUsageMB).toBe('number')
    expect(typeof snapshot.bootTime).toBe('string')
  })
})

describe('GET /api/stats', () => {
  const servers: Array<ReturnType<typeof createAuctionServer>> = []
  const sockets: WebSocket[] = []

  afterEach(async () => {
    for (const ws of sockets.splice(0)) ws.terminate()
    for (const srv of servers.splice(0)) {
      srv.manager.dispose()
      await new Promise<void>(resolve => srv.server.close(() => resolve()))
    }
  })

  async function startServer(adminToken?: string) {
    const srv = createAuctionServer({ adminToken: adminToken ?? '' })
    servers.push(srv)
    await new Promise<void>(resolve => srv.server.listen(0, '127.0.0.1', () => resolve()))
    const { port } = srv.server.address() as { port: number }
    return { srv, base: `http://127.0.0.1:${port}` }
  }

  it('protects aggregate counts and live-room detail behind the admin token', async () => {
    const { srv, base } = await startServer('test-admin-secret')

    expect((await fetch(`${base}/api/stats`)).status).toBe(401)
    const aggregate = await fetch(`${base}/api/stats`, { headers: { 'X-Admin-Token': 'test-admin-secret' } }).then(r => r.json()) as Record<string, unknown>
    expect(aggregate).toMatchObject({ activeRooms: 0, activePlayers: 0, activeSockets: 0, totalConnections: 0 })
    expect(aggregate.rooms).toBeUndefined()

    const denied = await fetch(`${base}/api/stats?detail=1`)
    expect(denied.status).toBe(401)

    const wrongToken = await fetch(`${base}/api/stats?detail=1`, { headers: { Authorization: 'Bearer nope' } })
    expect(wrongToken.status).toBe(401)

    const emptyDetail = await fetch(`${base}/api/stats?detail=1`, {
      headers: { Authorization: 'Bearer test-admin-secret' },
    }).then(r => r.json()) as { rooms: unknown[] }
    expect(emptyDetail.rooms).toEqual([])

    // Create a live room with one connected host, then inspect live users.
    const { port } = srv.server.address() as { port: number }
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`)
    sockets.push(ws)
    await new Promise<void>((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject) })
    const credentialPromise = new Promise<string>(resolve => {
      ws.on('message', raw => {
        const msg = JSON.parse(raw.toString()) as { type: string; credential?: string }
        if (msg.type === 'PRIVATE_CREDENTIAL' && msg.credential) resolve(msg.credential)
      })
    })
    ws.send(JSON.stringify({ type: 'CREATE_ROOM', clientId: 'stats-host', name: 'Stats Host' }))
    const credential = await credentialPromise
    // Wait for the authoritative claim instead of relying on scheduler speed.
    const claimed = new Promise<void>(resolve => {
      ws.on('message', raw => {
        const msg = JSON.parse(raw.toString())
        if (msg.type === 'ROOM_STATE' && msg.state.participants[0]?.teamId === 'csk') resolve()
      })
    })
    ws.send(JSON.stringify({ type: 'SELECT_TEAM', teamId: 'csk' }))
    await claimed

    const detail = await fetch(`${base}/api/stats?detail=1`, {
      headers: { Authorization: 'Bearer test-admin-secret' },
    }).then(r => r.json()) as {
      activeRooms: number; activePlayers: number; activeSockets: number; totalConnections: number
      rooms: Array<{ roomCode: string; phase: string; participants: Array<Record<string, unknown>> }>
    }
    expect(detail).toMatchObject({ activeRooms: 1, activePlayers: 1, activeSockets: 1, totalConnections: 1 })
    expect(detail.rooms).toHaveLength(1)
    expect(detail.rooms[0]).toMatchObject({ phase: 'lobby' })
    expect(detail.rooms[0].participants).toEqual([
      expect.objectContaining({ name: 'Stats Host', isHost: true, teamId: 'csk', connected: true }),
    ])
    // Credentials and credential hashes must never leak through stats.
    expect(JSON.stringify(detail)).not.toContain(credential)
    expect(JSON.stringify(detail)).not.toContain('CredentialHash')
    expect(JSON.stringify(detail)).not.toContain('stats-host')

    const health = await fetch(`${base}/api/health`).then(r => r.json()) as { ok: boolean }
    expect(health).toEqual({ ok: true })
  })

  it.each(['', '?detail=1'])('denies loopback stats%s without configuration', async suffix => {
    const { base } = await startServer()
    const res = await fetch(base + '/api/stats' + suffix, { headers: { Authorization: 'Bearer secret' } })
    expect(res.status).toBe(401)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.text()).not.toContain('secret')
    expect((await fetch(base + '/api/health')).status).toBe(200)
  })
})
