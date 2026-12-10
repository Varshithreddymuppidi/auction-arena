import crypto from 'node:crypto'
import type { WebSocket } from 'ws'
import { createInitialRoomState, reducer } from '../src/domain/auction.ts'
import type { ClientMessage, RoomState, ServerMessage } from '../src/domain/types.ts'

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const RESULT_REVEAL_MS = 2600
const ROOM_IDLE_TTL_MS = 6 * 60 * 60 * 1000

type SocketMeta = {
  roomCode: string
  clientId: string
}

type RoomRecord = {
  state: RoomState
  sockets: Map<string, Set<WebSocket>>
  tickTimer: ReturnType<typeof setInterval> | null
  resultTimer: ReturnType<typeof setTimeout> | null
  lastActivityAt: number
}

function generateRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bytes = crypto.randomBytes(6)
    let code = ''
    for (let i = 0; i < 6; i += 1) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
    }
    if (!existing.has(code)) return code
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase()
}

function send(ws: WebSocket, message: ServerMessage) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(message))
  }
}

export class RoomManager {
  private rooms = new Map<string, RoomRecord>()
  private socketMeta = new WeakMap<WebSocket, SocketMeta>()
  private cleanupInterval: ReturnType<typeof setInterval> | null = null

  constructor(options?: { enableCleanup?: boolean }) {
    if (options?.enableCleanup !== false) {
      this.cleanupInterval = setInterval(() => this.pruneIdleRooms(), 10 * 60 * 1000)
      this.cleanupInterval.unref?.()
    }
  }

  dispose() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval)
      this.cleanupInterval = null
    }
    for (const room of this.rooms.values()) {
      this.clearRoomTimers(room)
    }
    this.rooms.clear()
  }

  getRoomSummary(roomCode: string) {
    const normalized = roomCode.trim().toUpperCase()
    const room = this.rooms.get(normalized)
    if (!room) return null
    return {
      roomCode: room.state.roomCode,
      phase: room.state.phase,
      mode: room.state.mode,
      participantCount: room.state.participants.length,
      claimedCount: room.state.participants.filter(p => Boolean(p.teamId)).length,
    }
  }

  createRoom(hostId: string, hostName: string): RoomState {
    const cleanHostId = hostId.trim()
    const existingCodes = new Set(this.rooms.keys())
    const roomCode = generateRoomCode(existingCodes)
    const state = createInitialRoomState({
      roomCode,
      hostId: cleanHostId,
      hostName,
      // Per-room seed so the random in-set draws differ between rooms.
      seed: crypto.randomInt(1, 0xffffffff),
    })
    this.rooms.set(roomCode, {
      state,
      sockets: new Map(),
      tickTimer: null,
      resultTimer: null,
      lastActivityAt: Date.now(),
    })
    return state
  }

  getRoomState(roomCode: string): RoomState | null {
    return this.rooms.get(roomCode.trim().toUpperCase())?.state ?? null
  }

  handleMessage(ws: WebSocket, raw: string) {
    let msg: ClientMessage
    try {
      msg = JSON.parse(raw) as ClientMessage
    } catch {
      send(ws, { type: 'ERROR', code: 'BAD_JSON', message: 'Invalid message payload.' })
      return
    }

    if (msg.type === 'PING') {
      send(ws, { type: 'PONG' })
      return
    }

    if (msg.type === 'CREATE_ROOM') {
      const clientId = msg.clientId?.trim()
      if (!clientId) {
        send(ws, { type: 'ERROR', code: 'INVALID_CLIENT', message: 'Missing client identifier.' })
        return
      }
      this.detachSocket(ws)
      const created = this.createRoom(clientId, msg.name || 'Host')
      const room = this.rooms.get(created.roomCode)!
      this.attachSocket(room, clientId, ws)
      this.broadcast(room)
      return
    }

    if (msg.type === 'JOIN_ROOM') {
      const code = msg.roomCode?.trim().toUpperCase()
      const clientId = msg.clientId?.trim()
      if (!code || !clientId) {
        send(ws, { type: 'ERROR', code: 'INVALID_JOIN', message: 'Room code and player ID are required.' })
        return
      }
      const room = this.rooms.get(code)
      if (!room) {
        send(ws, { type: 'ERROR', code: 'ROOM_NOT_FOUND', message: `Room ${code} was not found.` })
        return
      }
      this.detachSocket(ws)
      room.state = reducer(room.state, {
        type: 'JOIN_PARTICIPANT',
        participantId: clientId,
        name: msg.name || 'Manager',
      })
      room.lastActivityAt = Date.now()
      this.attachSocket(room, clientId, ws)
      this.broadcast(room)
      return
    }

    const meta = this.socketMeta.get(ws)
    if (!meta) {
      send(ws, { type: 'ERROR', code: 'NOT_IN_ROOM', message: 'Join or create a room first.' })
      return
    }
    const room = this.rooms.get(meta.roomCode)
    if (!room) {
      send(ws, { type: 'ERROR', code: 'ROOM_NOT_FOUND', message: 'Room no longer exists.' })
      return
    }

    const { clientId } = meta
    room.lastActivityAt = Date.now()

    const hostOnlyTypes = new Set([
      'SET_MODE',
      'CONFIGURE_PURSE',
      'CONFIGURE_RETAINED_PRICES',
      'CONFIGURE_CLOCK',
      'START',
      'TOGGLE_PAUSE',
      'RESET',
    ])
    if (hostOnlyTypes.has(msg.type) && clientId !== room.state.hostId) {
      send(ws, { type: 'ERROR', code: 'HOST_ONLY', message: 'Only the room host can change settings or control the auction.' })
      return
    }

    switch (msg.type) {
      case 'SELECT_TEAM':
        room.state = reducer(room.state, { type: 'SELECT_TEAM', participantId: clientId, teamId: msg.teamId })
        break
      case 'SET_MODE':
        room.state = reducer(room.state, { type: 'SET_MODE', actorId: clientId, mode: msg.mode })
        break
      case 'CONFIGURE_PURSE':
        room.state = reducer(room.state, { type: 'CONFIGURE_PURSE', actorId: clientId, settings: msg.settings })
        break
      case 'CONFIGURE_RETAINED_PRICES':
        room.state = reducer(room.state, { type: 'CONFIGURE_RETAINED_PRICES', actorId: clientId, settings: msg.settings })
        break
      case 'CONFIGURE_CLOCK':
        room.state = reducer(room.state, { type: 'CONFIGURE_CLOCK', actorId: clientId, settings: msg.settings })
        break
      case 'START':
        if (room.state.participants.every(p => !p.teamId)) {
          send(ws, { type: 'ERROR', code: 'NO_TEAMS', message: 'At least one player must claim a franchise before starting.' })
          return
        }
        room.state = reducer(room.state, { type: 'START', actorId: clientId })
        break
      case 'TOGGLE_PAUSE':
        room.state = reducer(room.state, { type: 'TOGGLE_PAUSE', actorId: clientId })
        break
      case 'RESET':
        room.state = reducer(room.state, { type: 'RESET', actorId: clientId })
        break
      case 'BID':
        room.state = reducer(room.state, { type: 'BID', actorId: clientId })
        break
      case 'PASS':
        room.state = reducer(room.state, { type: 'PASS', actorId: clientId })
        break
      case 'CHAT':
        room.state = reducer(room.state, { type: 'CHAT', actorId: clientId, text: msg.text })
        break
    }

    this.syncTimers(room)
    this.broadcast(room)
  }

  handleDisconnect(ws: WebSocket) {
    this.detachSocket(ws)
  }

  private attachSocket(room: RoomRecord, clientId: string, ws: WebSocket) {
    let set = room.sockets.get(clientId)
    if (!set) {
      set = new Set()
      room.sockets.set(clientId, set)
    }
    set.add(ws)
    this.socketMeta.set(ws, { roomCode: room.state.roomCode, clientId })
    room.state = reducer(room.state, {
      type: 'SET_PARTICIPANT_CONNECTED',
      participantId: clientId,
      connected: true,
    })
  }

  private detachSocket(ws: WebSocket) {
    const meta = this.socketMeta.get(ws)
    if (!meta) return
    this.socketMeta.delete(ws)
    const room = this.rooms.get(meta.roomCode)
    if (!room) return
    const set = room.sockets.get(meta.clientId)
    if (set) {
      set.delete(ws)
      if (set.size === 0) {
        room.sockets.delete(meta.clientId)
        room.state = reducer(room.state, {
          type: 'SET_PARTICIPANT_CONNECTED',
          participantId: meta.clientId,
          connected: false,
        })
        this.broadcast(room)
      }
    }
  }

  private clearRoomTimers(room: RoomRecord) {
    if (room.tickTimer) {
      clearInterval(room.tickTimer)
      room.tickTimer = null
    }
    if (room.resultTimer) {
      clearTimeout(room.resultTimer)
      room.resultTimer = null
    }
  }

  private syncTimers(room: RoomRecord) {
    if (room.state.phase === 'live') {
      if (room.resultTimer) {
        clearTimeout(room.resultTimer)
        room.resultTimer = null
      }
      if (!room.tickTimer) {
        room.tickTimer = setInterval(() => {
          if (room.state.phase !== 'live') {
            this.syncTimers(room)
            return
          }
          room.state = reducer(room.state, { type: 'TICK' })
          this.syncTimers(room)
          this.broadcast(room)
        }, 1000)
      }
      return
    }

    if (room.state.phase === 'result') {
      if (room.tickTimer) {
        clearInterval(room.tickTimer)
        room.tickTimer = null
      }
      if (!room.resultTimer) {
        room.resultTimer = setTimeout(() => {
          room.resultTimer = null
          if (room.state.phase !== 'result') return
          room.state = reducer(room.state, { type: 'NEXT_LOT' })
          this.syncTimers(room)
          this.broadcast(room)
        }, RESULT_REVEAL_MS)
      }
      return
    }

    this.clearRoomTimers(room)
  }

  private broadcast(room: RoomRecord) {
    const payload: ServerMessage = { type: 'ROOM_STATE', state: room.state }
    const serialized = JSON.stringify(payload)
    for (const sockets of room.sockets.values()) {
      for (const ws of sockets) {
        if (ws.readyState === 1) {
          ws.send(serialized)
        }
      }
    }
  }

  private pruneIdleRooms() {
    const cutoff = Date.now() - ROOM_IDLE_TTL_MS
    for (const [code, room] of this.rooms.entries()) {
      if (room.sockets.size === 0 && room.lastActivityAt < cutoff) {
        this.clearRoomTimers(room)
        this.rooms.delete(code)
      }
    }
  }
}
