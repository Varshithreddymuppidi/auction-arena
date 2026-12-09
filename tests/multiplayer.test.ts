import { afterEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { createAuctionServer } from '../server/index.ts'
import type { ServerMessage } from '../src/domain/types.ts'

function connectClient(url: string) {
  return new Promise<{
    ws: WebSocket
    nextState: () => Promise<ServerMessage>
    send: (msg: unknown) => void
  }>((resolve, reject) => {
    const ws = new WebSocket(url)
    const queue: ServerMessage[] = []
    const waiters: Array<(msg: ServerMessage) => void> = []

    ws.on('message', raw => {
      const parsed = JSON.parse(raw.toString()) as ServerMessage
      const waiter = waiters.shift()
      if (waiter) waiter(parsed)
      else queue.push(parsed)
    })

    ws.on('open', () => {
      resolve({
        ws,
        send: msg => ws.send(JSON.stringify(msg)),
        nextState: () =>
          queue.length > 0
            ? Promise.resolve(queue.shift()!)
            : new Promise<ServerMessage>(res => waiters.push(res)),
      })
    })

    ws.on('error', reject)
  })
}

describe('multiplayer WebSocket room server', () => {
  const servers: Array<ReturnType<typeof createAuctionServer>> = []

  afterEach(async () => {
    for (const s of servers) {
      s.manager.dispose()
      await new Promise<void>(resolve => s.server.close(() => resolve()))
    }
    servers.length = 0
  })

  it('creates rooms, enforces host-only settings, shares via code, and syncs live bids & chat', async () => {
    const srv = createAuctionServer()
    servers.push(srv)

    await new Promise<void>(resolve => srv.server.listen(0, '127.0.0.1', () => resolve()))
    const address = srv.server.address() as { port: number }
    const wsUrl = `ws://127.0.0.1:${address.port}/ws`

    const host = await connectClient(wsUrl)
    host.send({ type: 'CREATE_ROOM', clientId: 'host-abc', name: 'Varshith' })
    const createdMsg = await host.nextState()
    expect(createdMsg.type).toBe('ROOM_STATE')
    if (createdMsg.type !== 'ROOM_STATE') return
    const roomCode = createdMsg.state.roomCode
    expect(roomCode).toHaveLength(6)
    expect(createdMsg.state.hostId).toBe('host-abc')

    // Guest joins using room code
    const guest = await connectClient(wsUrl)
    guest.send({ type: 'JOIN_ROOM', roomCode, clientId: 'guest-xyz', name: 'Arjun' })
    const guestJoined = await guest.nextState()
    await host.nextState() // host receives join broadcast
    expect(guestJoined.type).toBe('ROOM_STATE')
    if (guestJoined.type !== 'ROOM_STATE') return
    expect(guestJoined.state.participants).toHaveLength(2)

    // Guest cannot change mode
    guest.send({ type: 'SET_MODE', mode: 'mini-2027' })
    const errMsg = await guest.nextState()
    expect(errMsg.type).toBe('ERROR')
    if (errMsg.type === 'ERROR') {
      expect(errMsg.code).toBe('HOST_ONLY')
    }

    // Both claim franchises
    host.send({ type: 'SELECT_TEAM', teamId: 'csk' })
    await host.nextState()
    await guest.nextState()

    guest.send({ type: 'SELECT_TEAM', teamId: 'mi' })
    await host.nextState()
    await guest.nextState()

    // Host starts auction
    host.send({ type: 'START' })
    const startedHost = await host.nextState()
    await guest.nextState()
    expect(startedHost.type).toBe('ROOM_STATE')
    if (startedHost.type !== 'ROOM_STATE') return
    expect(startedHost.state.phase).toBe('live')

    // Host bids, Guest chats, Guest passes -> immediate SOLD
    host.send({ type: 'BID' })
    await host.nextState()
    await guest.nextState()

    guest.send({ type: 'CHAT', text: 'Too expensive!' })
    const chatBroadcast = await host.nextState()
    await guest.nextState()
    if (chatBroadcast.type === 'ROOM_STATE') {
      expect(chatBroadcast.state.messages.some(m => m.type === 'chat' && m.text === 'Too expensive!')).toBe(true)
    }

    guest.send({ type: 'PASS' })
    const soldHost = await host.nextState()
    await guest.nextState()
    expect(soldHost.type).toBe('ROOM_STATE')
    if (soldHost.type === 'ROOM_STATE') {
      expect(soldHost.state.phase).toBe('result')
      expect(soldHost.state.results.at(-1)?.soldTo).toBe('csk')
    }

    host.ws.close()
    guest.ws.close()
  })
})
