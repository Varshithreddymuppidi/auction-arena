import { afterEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { createAuctionServer } from '../server/index.ts'
import type { ServerMessage } from '../src/domain/types.ts'

function connectClient(url: string) {
  return new Promise<{
    ws: WebSocket
    nextState: () => Promise<ServerMessage>
    nextCredential: () => Promise<Extract<ServerMessage, { type: 'PRIVATE_CREDENTIAL' }>>
    send: (msg: unknown) => void
  }>((resolve, reject) => {
    const ws = new WebSocket(url)
    // Keep credentials separate so a state waiter cannot consume them or vice versa.
    function inbox<T>() {
      const queue: T[] = []
      const waiters: Array<(value: T) => void> = []
      return {
        push(value: T) {
          const waiter = waiters.shift()
          if (waiter) waiter(value)
          else queue.push(value)
        },
        next: () => queue.length ? Promise.resolve(queue.shift()!) : new Promise<T>(res => waiters.push(res)),
      }
    }
    const credentials = inbox<Extract<ServerMessage, { type: 'PRIVATE_CREDENTIAL' }>>()
    const states = inbox<ServerMessage>()
    ws.on('message', raw => {
      const message = JSON.parse(raw.toString()) as ServerMessage
      if (message.type === 'PRIVATE_CREDENTIAL') credentials.push(message)
      if (message.type === 'ROOM_STATE' || message.type === 'ERROR') states.push(message)
    })
    ws.on('open', () => resolve({
      ws,
      send: msg => ws.send(JSON.stringify(msg)),
      nextState: states.next,
      nextCredential: credentials.next,
    }))
    ws.on('error', reject)
  })
}

describe('multiplayer WebSocket room server', () => {
  const servers: Array<ReturnType<typeof createAuctionServer>> = []

  afterEach(async () => {
    for (const s of servers.splice(0)) {
      for (const client of s.wss.clients) client.terminate()
      s.manager.dispose()
      await new Promise<void>(resolve => s.server.close(() => resolve()))
    }
    vi.useRealTimers()
  })

  it('creates rooms, enforces host-only settings, shares via code, and syncs live bids & chat', async () => {
    // Keep WebSocket I/O real but freeze the introduction and bidding clocks
    // until both peers have observed the previous room transition.
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    const srv = createAuctionServer()
    servers.push(srv)

    await new Promise<void>(resolve => srv.server.listen(0, '127.0.0.1', () => resolve()))
    const address = srv.server.address() as { port: number }
    const wsUrl = `ws://127.0.0.1:${address.port}/ws`

    let host = await connectClient(wsUrl)
    host.send({ type: 'CREATE_ROOM', clientId: 'host-abc', name: 'Varshith' })
    const hostCredentialPromise = host.nextCredential()
    const createdMsg = await host.nextState()
    const hostCredential = await hostCredentialPromise
    expect(createdMsg.type).toBe('ROOM_STATE')
    if (createdMsg.type !== 'ROOM_STATE') return
    expect(hostCredential.credential).toMatch(/^[a-f0-9]{64}$/)
    expect(hostCredential.role).toBe('host')
    expect(JSON.stringify(createdMsg.state)).not.toContain(hostCredential.credential)
    const roomCode = createdMsg.state.roomCode
    expect(roomCode).toHaveLength(6)
    expect(createdMsg.state.hostId).toBe('host-abc')

    // Guest joins using room code
    const guest = await connectClient(wsUrl)
    guest.send({ type: 'JOIN_ROOM', roomCode, clientId: 'guest-xyz', name: 'Arjun' })
    const guestCredentialPromise = guest.nextCredential()
    const guestJoined = await guest.nextState()
    const guestCredential = await guestCredentialPromise
    await host.nextState() // host receives join broadcast
    expect(guestJoined.type).toBe('ROOM_STATE')
    if (guestJoined.type !== 'ROOM_STATE') return
    expect(guestJoined.state.participants).toHaveLength(2)
    expect(guestCredential.role).toBe('participant')
    expect(JSON.stringify(guestJoined.state)).not.toContain(guestCredential.credential)

    guest.send({ type: 'SET_NAME', name: '  Arjun Manager  ' })
    const renamedRoom = await guest.nextState()
    await host.nextState()
    expect(renamedRoom.type).toBe('ROOM_STATE')
    if (renamedRoom.type === 'ROOM_STATE') {
      expect(renamedRoom.state.participants.find(participant => participant.id === 'guest-xyz')?.name).toBe('Arjun Manager')
      expect(renamedRoom.state.participants.find(participant => participant.id === 'host-abc')?.name).toBe('Varshith')
    }

    // Copying the public host ID does not authenticate a socket.
    const impersonator = await connectClient(wsUrl)
    impersonator.send({ type: 'JOIN_ROOM', roomCode, clientId: 'host-abc', name: 'Impersonator' })
    const impersonationError = await impersonator.nextState()
    expect(impersonationError.type).toBe('ERROR')
    if (impersonationError.type === 'ERROR') expect(impersonationError.code).toBe('AUTHENTICATION_FAILED')
    impersonator.ws.close()

    const hostWrongCredential = await connectClient(wsUrl)
    hostWrongCredential.send({
      type: 'JOIN_ROOM', roomCode, clientId: 'host-abc', name: 'Impersonator', credential: '0'.repeat(64),
    })
    const hostCredentialError = await hostWrongCredential.nextState()
    expect(hostCredentialError.type).toBe('ERROR')
    if (hostCredentialError.type === 'ERROR') expect(hostCredentialError.code).toBe('AUTHENTICATION_FAILED')
    hostWrongCredential.ws.close()

    const participantImpersonator = await connectClient(wsUrl)
    participantImpersonator.send({
      type: 'JOIN_ROOM', roomCode, clientId: 'guest-xyz', name: 'Impersonator', credential: hostCredential.credential,
    })
    const participantCredentialError = await participantImpersonator.nextState()
    expect(participantCredentialError.type).toBe('ERROR')
    if (participantCredentialError.type === 'ERROR') expect(participantCredentialError.code).toBe('AUTHENTICATION_FAILED')
    participantImpersonator.ws.close()

    // Guest cannot change mode
    guest.send({ type: 'SET_MODE', mode: 'mini-2027' })
    const errMsg = await guest.nextState()
    expect(errMsg.type).toBe('ERROR')
    if (errMsg.type === 'ERROR') {
      expect(errMsg.code).toBe('HOST_ONLY')
    }

    for (const forbiddenMessage of [
      { type: 'CONFIGURE_CLOCK', settings: { preset: 'fast', openSeconds: 8, bidSeconds: 6 } },
      { type: 'CONFIGURE_PURSE', settings: { mode: 'common', commonPurse: 180, teamPurses: {}, auctionLength: 'full' } },
      { type: 'CONFIGURE_RETAINED_PRICES', settings: { mode: 'manual', defaultPrice: 0.75, prices: {} } },
      { type: 'START' },
      { type: 'TOGGLE_PAUSE' },
      { type: 'RESET' },
    ]) {
      guest.send(forbiddenMessage)
      const forbiddenResponse = await guest.nextState()
      expect(forbiddenResponse.type).toBe('ERROR')
      if (forbiddenResponse.type === 'ERROR') expect(forbiddenResponse.code).toBe('HOST_ONLY')
    }

    const originalHostClosed = new Promise<void>(resolve => host.ws.once('close', () => resolve()))
    host.ws.close()
    await originalHostClosed
    const hostOfflineState = await guest.nextState()
    expect(hostOfflineState.type).toBe('ROOM_STATE')
    if (hostOfflineState.type === 'ROOM_STATE') {
      expect(hostOfflineState.state.participants.find(p => p.id === 'host-abc')?.connected).toBe(false)
    }

    const hostReconnect = await connectClient(wsUrl)
    hostReconnect.send({
      type: 'JOIN_ROOM',
      roomCode,
      clientId: 'host-abc',
      name: 'Varshith',
      credential: hostCredential.credential,
    })
    const hostReconnectedState = await hostReconnect.nextState()
    expect(hostReconnectedState.type).toBe('ROOM_STATE')
    if (hostReconnectedState.type === 'ROOM_STATE') expect(hostReconnectedState.state.hostId).toBe('host-abc')
    await guest.nextState()
    host = hostReconnect

    const rejectedHostReconnect = await connectClient(wsUrl)
    rejectedHostReconnect.send({
      type: 'JOIN_ROOM', roomCode, clientId: 'host-abc', name: 'Varshith', credential: 'f'.repeat(64),
    })
    const rejectedReconnectMessage = await rejectedHostReconnect.nextState()
    expect(rejectedReconnectMessage.type).toBe('ERROR')
    if (rejectedReconnectMessage.type === 'ERROR') expect(rejectedReconnectMessage.code).toBe('AUTHENTICATION_FAILED')
    rejectedHostReconnect.ws.close()
    host.send({ type: 'CONFIGURE_CLOCK', settings: { preset: 'fast', openSeconds: 8, bidSeconds: 6 } })
    const hostClockUpdate = await host.nextState()
    const guestClockUpdate = await guest.nextState()
    expect(hostClockUpdate.type).toBe('ROOM_STATE')
    expect(guestClockUpdate.type).toBe('ROOM_STATE')
    if (guestClockUpdate.type === 'ROOM_STATE') {
      expect(guestClockUpdate.state.clockSettings).toMatchObject({ preset: 'fast', openSeconds: 8, bidSeconds: 6 })
    }

    // Both claim franchises
    host.send({ type: 'SELECT_TEAM', teamId: 'csk' })
    await host.nextState()
    await guest.nextState()

    guest.send({ type: 'SELECT_TEAM', teamId: 'csk' })
    const duplicateClaim = await guest.nextState()
    await host.nextState()
    expect(duplicateClaim.type).toBe('ROOM_STATE')
    if (duplicateClaim.type === 'ROOM_STATE') {
      expect(duplicateClaim.state.participants.find(participant => participant.id === 'host-abc')?.teamId).toBe('csk')
      expect(duplicateClaim.state.participants.find(participant => participant.id === 'guest-xyz')?.teamId).toBeNull()
    }

    guest.send({ type: 'SELECT_TEAM', teamId: 'mi' })
    await host.nextState()
    await guest.nextState()

    // Host starts auction
    host.send({ type: 'START' })
    const startedHost = await host.nextState()
    const startedGuest = await guest.nextState()
    expect(startedHost.type).toBe('ROOM_STATE')
    if (startedHost.type !== 'ROOM_STATE') return
    expect(startedHost.state.phase).toBe('live')

    expect(startedHost.state.introduction?.opening).toBe(true)
    expect(startedGuest).toEqual(startedHost)
    host.send({ type: 'BID' })
    expect(await host.nextState()).toMatchObject({ type: 'ERROR', code: 'SET_INTRODUCTION' })

    guest.ws.close()
    await host.nextState()
    const reconnected = await connectClient(wsUrl)
    reconnected.send({ type: 'JOIN_ROOM', roomCode, clientId: 'guest-xyz', credential: guestCredential.credential })
    const joinedDuringIntro = await reconnected.nextState()
    await host.nextState()
    expect(joinedDuringIntro).toMatchObject({ state: { introduction: startedHost.state.introduction } })
    vi.advanceTimersByTime(startedHost.state.introduction!.endsAt - Date.now())
    const liveHost = await host.nextState()
    expect(await reconnected.nextState()).toEqual(liveHost)
    expect(liveHost).toMatchObject({ state: { seconds: startedHost.state.seconds } })
    if (liveHost.type !== 'ROOM_STATE') throw new Error('Expected live room state')
    expect(liveHost.state.introduction).toBeUndefined()

    // Host bids, Guest chats, Guest passes -> immediate SOLD
    host.send({ type: 'BID' })
    await host.nextState()
    await reconnected.nextState()

    reconnected.send({ type: 'CHAT', text: 'Too expensive!' })
    const chatBroadcast = await host.nextState()
    await reconnected.nextState()
    if (chatBroadcast.type === 'ROOM_STATE') {
      expect(chatBroadcast.state.messages.some(m => m.type === 'chat' && m.text === 'Too expensive!')).toBe(true)
    }

    reconnected.send({ type: 'PASS' })
    const soldHost = await host.nextState()
    await reconnected.nextState()
    expect(soldHost.type).toBe('ROOM_STATE')
    if (soldHost.type === 'ROOM_STATE') {
      expect(soldHost.state.phase).toBe('result')
      expect(soldHost.state.results.at(-1)?.soldTo).toBe('csk')
    }

    reconnected.ws.close()
    host.ws.close()
  }, 15_000)

  it('requires the host franchise, releases explicit leaves, retains disconnect claims, and never transfers host', async () => {
    const srv = createAuctionServer()
    servers.push(srv)

    await new Promise<void>(resolve => srv.server.listen(0, '127.0.0.1', () => resolve()))
    const address = srv.server.address() as { port: number }
    const wsUrl = `ws://127.0.0.1:${address.port}/ws`

    const host = await connectClient(wsUrl)
    host.send({ type: 'CREATE_ROOM', clientId: 'stable-host', name: 'Host' })
    const hostCredentialResponse = host.nextCredential()
    const created = await host.nextState()
    await hostCredentialResponse
    expect(created.type).toBe('ROOM_STATE')
    if (created.type !== 'ROOM_STATE') return

    const guest = await connectClient(wsUrl)
    guest.send({ type: 'JOIN_ROOM', roomCode: created.state.roomCode, clientId: 'stable-guest', name: 'Guest' })
    const guestCredentialResponse = guest.nextCredential()
    await guest.nextState()
    const stableGuestCredential = await guestCredentialResponse
    await host.nextState()

    guest.send({ type: 'SELECT_TEAM', teamId: 'mi' })
    await guest.nextState()
    await host.nextState()
    host.send({ type: 'START' })
    const missingHostTeam = await host.nextState()
    expect(missingHostTeam.type).toBe('ERROR')
    if (missingHostTeam.type === 'ERROR') expect(missingHostTeam.code).toBe('HOST_TEAM_REQUIRED')

    host.send({ type: 'SELECT_TEAM', teamId: 'csk' })
    await host.nextState()
    await guest.nextState()

    guest.send({ type: 'LEAVE_ROOM' })
    guest.ws.close()
    const afterLeave = await host.nextState()
    expect(afterLeave.type).toBe('ROOM_STATE')
    if (afterLeave.type !== 'ROOM_STATE') return
    expect(afterLeave.state.participants).toHaveLength(2)
    expect(afterLeave.state.participants.find(p => p.id === 'stable-guest')).toMatchObject({ teamId: null, connected: false })

    const guestAgain = await connectClient(wsUrl)
    guestAgain.send({
      type: 'JOIN_ROOM', roomCode: created.state.roomCode, clientId: 'stable-guest',
      name: 'Guest', credential: stableGuestCredential.credential,
    })
    const rejectedLeftParticipant = await guestAgain.nextState()
    expect(rejectedLeftParticipant.type).toBe('ERROR')
    if (rejectedLeftParticipant.type === 'ERROR') expect(rejectedLeftParticipant.code).toBe('AUTHENTICATION_FAILED')
    guestAgain.ws.close()

    // A deliberate leave revokes the old identity; returning requires a new
    // public ID and a separately issued credential.
    const guestRejoined = await connectClient(wsUrl)
    guestRejoined.send({ type: 'JOIN_ROOM', roomCode: created.state.roomCode, clientId: 'new-guest', name: 'Guest' })
    const guestAgainCredentialPromise = guestRejoined.nextCredential()
    const guestRejoinedState = await guestRejoined.nextState()
    const guestAgainCredential = await guestAgainCredentialPromise
    await host.nextState()
    expect(guestRejoinedState.type).toBe('ROOM_STATE')
    if (guestRejoinedState.type !== 'ROOM_STATE') return
    expect(guestRejoinedState.state.participants).toHaveLength(3)
    expect(guestRejoinedState.state.participants.find(p => p.id === 'new-guest')).toMatchObject({ teamId: null, connected: true })

    // Two authenticated sockets share one participant; closing one must not
    // mark that participant offline while the other remains active.
    const guestSecondSocket = await connectClient(wsUrl)
    guestSecondSocket.send({
      type: 'JOIN_ROOM', roomCode: created.state.roomCode, clientId: 'new-guest',
      name: 'Guest', credential: guestAgainCredential.credential,
    })
    await guestSecondSocket.nextState()
    await guestRejoined.nextState()
    await host.nextState()
    const firstSocketClosed = new Promise<void>(resolve => guestRejoined.ws.once('close', () => resolve()))
    guestRejoined.ws.close()
    await firstSocketClosed
    expect(srv.manager.getRoomState(created.state.roomCode)?.participants.find(p => p.id === 'new-guest')?.connected).toBe(true)

    guestSecondSocket.send({ type: 'SELECT_TEAM', teamId: 'mi' })
    await guestSecondSocket.nextState()
    await host.nextState()
    guestSecondSocket.ws.close()
    const afterDisconnect = await host.nextState()
    expect(afterDisconnect.type).toBe('ROOM_STATE')
    if (afterDisconnect.type !== 'ROOM_STATE') return
    expect(afterDisconnect.state.participants.find(p => p.id === 'new-guest')).toMatchObject({ teamId: 'mi', connected: false })

    const guestFinal = await connectClient(wsUrl)
    guestFinal.send({
      type: 'JOIN_ROOM', roomCode: created.state.roomCode, clientId: 'new-guest',
      name: 'Guest', credential: guestAgainCredential.credential,
    })
    await guestFinal.nextState()
    await host.nextState()
    host.ws.close()
    const hostDisconnected = await guestFinal.nextState()
    expect(hostDisconnected.type).toBe('ROOM_STATE')
    if (hostDisconnected.type !== 'ROOM_STATE') return
    expect(hostDisconnected.state.hostId).toBe('stable-host')
    expect(hostDisconnected.state.participants.find(p => p.id === 'stable-host')).toMatchObject({ teamId: 'csk', connected: false })

    guestFinal.send({ type: 'START' })
    const noHostTransfer = await guestFinal.nextState()
    expect(noHostTransfer.type).toBe('ERROR')
    if (noHostTransfer.type === 'ERROR') expect(noHostTransfer.code).toBe('HOST_ONLY')
    guestFinal.ws.close()
  })

  it('validates the authoritative auction setup before the host can start', async () => {
    const srv = createAuctionServer()
    servers.push(srv)

    await new Promise<void>(resolve => srv.server.listen(0, '127.0.0.1', () => resolve()))
    const address = srv.server.address() as { port: number }
    const host = await connectClient(`ws://127.0.0.1:${address.port}/ws`)
    host.send({ type: 'CREATE_ROOM', clientId: 'setup-host', name: 'Host' })
    const credentialResponse = host.nextCredential()
    const created = await host.nextState()
    await credentialResponse
    expect(created.type).toBe('ROOM_STATE')
    if (created.type !== 'ROOM_STATE') return

    host.send({ type: 'SELECT_TEAM', teamId: 'csk' })
    await host.nextState()
    const room = srv.manager.getRoomState(created.state.roomCode)
    if (room) room.players = []

    host.send({ type: 'START' })
    const invalidSetup = await host.nextState()
    expect(invalidSetup.type).toBe('ERROR')
    if (invalidSetup.type === 'ERROR') expect(invalidSetup.code).toBe('INVALID_AUCTION_SETUP')
    expect(srv.manager.getRoomState(created.state.roomCode)?.phase).toBe('lobby')
    host.ws.close()
  })
})
