import { afterEach, expect, test, vi } from 'vitest'
import type { WebSocket } from 'ws'
import { RoomManager } from '../server/roomManager.ts'
import { createInitialRoomState, reducer } from '../src/domain/auction.ts'
import type { ClientMessage, ServerMessage } from '../src/domain/types.ts'
import { SET_INTRO_DURATION_MS } from '../src/domain/setIntroduction.ts'

afterEach(() => { vi.useRealTimers() })

function client(manager: RoomManager) {
  let last: ServerMessage
  const socket = {
    readyState: 1,
    send(raw: string) { last = JSON.parse(raw) },
  } as unknown as WebSocket
  return {
    send(message: ClientMessage) { manager.handleMessage(socket, JSON.stringify(message)) },
    read: () => last,
    disconnect: () => manager.handleDisconnect(socket),
  }
}

test('full bid seconds, timer-only updates, stale actions and reset across mixed clients', () => {
  vi.useFakeTimers()
  const manager = new RoomManager({ enableCleanup: false })
  try {
    const host = client(manager)
    const guest = client(manager)
    host.send({ type: 'CREATE_ROOM', name: 'Host', clientId: 'host', clockUpdates: true })
    const snapshot = host.read()
    if (snapshot.type !== 'ROOM_STATE') throw Error('No initial snapshot')
    const roomCode = snapshot.state.roomCode
    const state = () => manager.getRoomState(roomCode)!
    guest.send({ type: 'JOIN_ROOM', roomCode, clientId: 'guest', name: 'Guest' })
    host.send({ type: 'SELECT_TEAM', teamId: 'csk' })
    guest.send({ type: 'SELECT_TEAM', teamId: 'mi' })
    host.send({ type: 'START' })
    vi.advanceTimersByTime(SET_INTRO_DURATION_MS + 950)
    const lotId = state().lotId
    host.send({ type: 'BID', lotId })
    const limit = state().clockSettings.bidSeconds
    vi.advanceTimersByTime(999)
    expect(state().seconds).toBe(limit)
    host.send({ type: 'BID', lotId }) // invalid duplicate cannot extend the clock
    vi.advanceTimersByTime(1)
    expect(host.read()).toMatchObject({ type: 'CLOCK', roomCode, lotId, seconds: limit - 1 })
    expect(guest.read()).toMatchObject({ type: 'ROOM_STATE', state: { seconds: limit - 1 } })
    expect(state().bidHistory).toHaveLength(1)
    guest.send({ type: 'PASS', lotId })
    expect(host.read()).toMatchObject({ type: 'ROOM_STATE', state: { phase: 'result' } })
    vi.advanceTimersByTime(2600)
    expect(state().phase).toBe('live')
    const second = state()
    for (const type of ['BID', 'PASS'] as const) {
      host.send({ type, lotId })
      expect(host.read()).toMatchObject({ type: 'ERROR', code: 'STALE_LOT' })
      expect(state()).toBe(second)
    }
    host.send({ type: 'RESET' })
    host.send({ type: 'START' })
    vi.advanceTimersByTime(SET_INTRO_DURATION_MS)
    host.send({ type: 'BID', lotId })
    expect(state().currentBid).toBe(0)
    expect(state().lotId).toBeGreaterThan(second.lotId)
    vi.advanceTimersByTime(state().seconds * 1000)
    expect(host.read()).toMatchObject({ type: 'ROOM_STATE', state: { phase: 'result' } })
    expect(state().results).toHaveLength(1)
    host.disconnect()
    guest.disconnect()
  } finally {
    manager.dispose()
  }
  expect(vi.getTimerCount()).toBe(0)
})

test('chat retains distinct keys during bursts after the rolling feed fills', () => {
  let state = createInitialRoomState({ hostName: 'Test', hostId: 'h', now: 1000 })
  for (let i = 0; i < 450; i++) {
    state = reducer(state, { type: 'CHAT', actorId: 'h', text: String(i), now: 1000 })
  }
  expect(state.messages).toHaveLength(200)
  expect(new Set(state.messages.map(m => m.id)).size).toBe(200)
  expect(state.messages[0].text).toBe('250')
})

test('all 466 Mega lots and all 466 unsold returns settle exactly once per round', () => {
  let state = createInitialRoomState({ hostName: 'Host', hostId: 'h', seed: 27 })
  state = reducer(state, { type: 'SELECT_TEAM', participantId: 'h', teamId: 'csk' })
  state = reducer(state, { type: 'START', actorId: 'h' })
  for (let index = 0; index < 932; index++) {
    if (state.introduction) state = reducer(state, { type: 'FINISH_INTRODUCTION', now: state.introduction.endsAt })
    expect(state.phase).toBe('live')
    expect(state.secondChanceStarted).toBe(index >= 466)
    state = reducer(state, { type: 'PASS', actorId: 'h' })
    state = reducer(state, { type: 'NEXT_LOT' })
  }
  expect(state.phase).toBe('complete')
  expect(state.results).toHaveLength(932)
  const ids = state.results.map(r => r.player.id)
  expect(new Set(ids.slice(0,466)).size).toBe(466)
  expect(ids.slice(466).sort()).toEqual(ids.slice(0,466).sort())
})
