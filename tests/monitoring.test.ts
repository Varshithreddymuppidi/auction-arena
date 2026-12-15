import { describe, expect, it, vi } from 'vitest'
import type { WebSocket } from 'ws'
import type { RoomState, ServerMessage } from '../src/domain/types.ts'
import { acquisition, connectionEvents, eventProperties, hasConsent } from '../src/analytics.ts'
import { safeError } from '../src/domain/errorPrivacy.ts'
import { RoomManager } from '../server/roomManager.ts'

describe('monitoring privacy', () => {
  it('defaults off and reduces arbitrary URLs to categories', () => {
    expect(hasConsent()).toBe(false)
    expect(acquisition('https://www.google.com/search?q=private')).toBe('search')
    expect(acquisition('https://name.example/?room=ABC123')).toBe('referral')
    expect(acquisition('private')).toBe('unknown')
  })

  it('rejects unlisted events and strips properties except bounded counts', () => {
    expect(eventProperties('chat' as never)).toBeNull()
    expect(eventProperties('room_joined', { name: 'private' } as never)).toEqual({})
    expect(eventProperties('auction_started', 'ABC123' as never)).toBeNull()
    expect(eventProperties('auction_completed', 11)).toBeNull()
    expect(eventProperties('auction_completed', 6)).toEqual({ participants: 6 })
  })

  it('rebuilds errors without private data or arbitrary error labels', () => {
    const secret = 'private-ABC123'
    const error = safeError({
      type: undefined, message: secret, tags: { name: secret }, user: { id: secret },
      breadcrumbs: [{ message: secret }], extra: { chat: secret },
      request: { url: '/?room=' + secret, headers: { Authorization: secret } },
      exception: { values: [{ type: secret, value: secret, stacktrace: {
        frames: [{ filename: secret, function: secret, lineno: 42, vars: { secret } }],
      } }] },
    })
    expect(JSON.stringify(error)).not.toContain(secret)
    expect(error.exception?.values?.[0].stacktrace?.frames?.[0].lineno).toBe(42)
  })

  it('counts one outcome per attempt and excludes restored joins', () => {
    const emit = vi.fn()
    const guest = connectionEvents(true, false, emit)
    guest.accepted()
    guest.accepted()
    guest.rejected()
    guest.closed(true)
    const restored = connectionEvents(false, false, emit)
    restored.accepted()
    const failed = connectionEvents(true, false, emit)
    failed.rejected()
    failed.rejected()
    const host = connectionEvents(false, true, emit)
    host.accepted()
    host.accepted()
    expect(emit.mock.calls.flat()).toEqual(['room_joined', 'unexpected_disconnect', 'room_join_failed', 'room_created'])
  })
})

it('emits confirmed transitions once across host tabs, retries, pauses and reconnects', () => {
  vi.useFakeTimers()
  const manager = new RoomManager({ enableCleanup: false })
  const packets: ServerMessage[] = []
  const socket = () => ({ readyState: 1, send: (raw: string) => packets.push(JSON.parse(raw)) }) as unknown as WebSocket
  const host = socket()
  const tab = socket()
  const send = (ws: WebSocket, type: string, fields = {}) => manager.handleMessage(ws, JSON.stringify({ type, ...fields }))
  const metrics = () => packets.filter(p => p.type === 'AUCTION_METRIC')
  try {
    send(host, 'CREATE_ROOM', { clientId: 'host', name: 'Private', auctionMetrics: true })
    const issued = packets.find(p => p.type === 'PRIVATE_CREDENTIAL')!
    const { roomCode, credential } = issued
    send(host, 'START')
    expect(metrics()).toEqual([])
    send(host, 'SELECT_TEAM', { teamId: 'csk' })
    const join = { roomCode, credential, clientId: 'host', name: 'Private', auctionMetrics: true }
    send(tab, 'JOIN_ROOM', join)
    // Limit the actual timed auction to one lot for this test.
    const room = (manager as unknown as { rooms: Map<string, { state: RoomState }> }).rooms.get(roomCode)!
    room.state.players = room.state.players.slice(0, 1)
    send(host, 'START')
    send(host, 'START')
    send(host, 'TOGGLE_PAUSE')
    send(host, 'TOGGLE_PAUSE')
    manager.handleDisconnect(host)
    send(socket(), 'JOIN_ROOM', join)
    vi.advanceTimersByTime(120000)
    expect(manager.telemetry.matchesCompleted).toBe(1)
    expect(metrics()).toEqual([
      { type: 'AUCTION_METRIC', event: 'auction_started', participants: 1 },
      { type: 'AUCTION_METRIC', event: 'auction_completed', participants: 1 },
    ])
  } finally {
    manager.dispose()
    vi.useRealTimers()
  }
})
