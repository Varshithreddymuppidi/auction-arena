import crypto from 'node:crypto'
import type { WebSocket } from 'ws'
import { MINIMUM_SCRATCH_PURSE, RETAINED_PRICE_FLOOR } from '../src/data/ipl2027.ts'
import { createInitialRoomState, reducer } from '../src/domain/auction.ts'
import type { ClientMessage, RoomState, ServerMessage } from '../src/domain/types.ts'
import { ServerTelemetry } from './telemetry.ts'

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const RESULT_REVEAL_MS = 2600
const ROOM_IDLE_TTL_MS = 6 * 60 * 60 * 1000
const CREDENTIAL_BYTES = 32
const CREDENTIAL_PATTERN = /^[a-f0-9]{64}$/i
const CLIENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/

function hashCredential(credential: string): string {
  return crypto.createHash('sha256').update(credential, 'utf8').digest('hex')
}

function issueCredential(): { credential: string; hash: string } {
  const credential = crypto.randomBytes(CREDENTIAL_BYTES).toString('hex')
  return { credential, hash: hashCredential(credential) }
}

function verifyCredential(credential: unknown, expectedHash: string | null | undefined): boolean {
  if (typeof credential !== 'string' || !CREDENTIAL_PATTERN.test(credential) || !expectedHash) return false
  const suppliedHash = Buffer.from(hashCredential(credential), 'hex')
  const expected = Buffer.from(expectedHash, 'hex')
  return suppliedHash.length === expected.length && crypto.timingSafeEqual(suppliedHash, expected)
}

function hashesMatch(first: string | null | undefined, second: string | null | undefined): boolean {
  if (!first || !second) return false
  const a = Buffer.from(first, 'hex')
  const b = Buffer.from(second, 'hex')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function hasValidAuctionSetup(state: RoomState): boolean {
  if (state.players.length === 0 || state.teams.length === 0) return false
  const clock = state.clockSettings
  if (
    !['fast', 'standard', 'relaxed'].includes(clock.preset) ||
    !Number.isInteger(clock.openSeconds) || clock.openSeconds < 3 || clock.openSeconds > 60 ||
    !Number.isInteger(clock.bidSeconds) || clock.bidSeconds < 3 || clock.bidSeconds > 60
  ) return false

  if (state.mode !== 'scratch' && state.mode !== 'mini-2027') return false
  if (state.mode === 'mini-2027') return true

  const purse = state.purseSettings
  if (
    !['common', 'individual'].includes(purse.mode) ||
    !['quick', 'standard', 'full'].includes(purse.auctionLength)
  ) return false
  const purses = purse.mode === 'common'
    ? [purse.commonPurse]
    : state.teams.map(team => purse.teamPurses[team.id])
  if (purses.some(amount => !Number.isFinite(amount) || amount < MINIMUM_SCRATCH_PURSE || amount > 180)) return false

  const retained = state.retainedPriceSettings
  if (
    !['default', 'manual'].includes(retained.mode) ||
    !Number.isFinite(retained.defaultPrice) || retained.defaultPrice < RETAINED_PRICE_FLOOR || retained.defaultPrice > 2 ||
    Object.values(retained.prices).some(price => !Number.isFinite(price) || price < RETAINED_PRICE_FLOOR || price > 2)
  ) return false
  return true
}

type SocketMeta = {
  clockUpdates: boolean
  auctionMetrics: boolean
  roomCode: string
  clientId: string
  authenticated: boolean
  isHost: boolean
  credentialHash: string
}

type RoomRecord = {
  state: RoomState
  hostCredentialHash: string | null
  participantCredentialHashes: Map<string, string>
  sockets: Map<string, Set<WebSocket>>
  introTimer: ReturnType<typeof setTimeout> | null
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
  readonly telemetry = new ServerTelemetry()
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

  private liveCounts() {
    let activePlayers = 0
    let activeSockets = 0
    for (const room of this.rooms.values()) {
      activePlayers += room.state.participants.filter(p => p.connected).length
      for (const sockets of room.sockets.values()) activeSockets += sockets.size
    }
    return { activePlayers, activeSockets, activeRooms: this.rooms.size }
  }

  /** Aggregate counters only - authenticated operators only (see /api/stats). */
  getTelemetrySnapshot() {
    const counts = this.liveCounts()
    return { ...this.telemetry.snapshot(counts.activePlayers, counts.activeRooms), activeSockets: counts.activeSockets }
  }

  /**
   * Operator view of live rooms/users for /api/stats?detail=1. Intentionally
   * excludes credential hashes and raw clientIds (participant names/teams are
   * already visible to everyone in the room; this just aggregates them).
   */
  getLiveSnapshot() {
    return [...this.rooms.values()]
      .sort((a, b) => a.lastActivityAt - b.lastActivityAt)
      .map(room => ({
        roomCode: room.state.roomCode,
        phase: room.state.phase,
        mode: room.state.mode,
        lotIndex: room.state.lotIndex,
        leaderId: room.state.leaderId,
        lastActivityAt: new Date(room.lastActivityAt).toISOString(),
        socketCount: [...room.sockets.values()].reduce((sum, set) => sum + set.size, 0),
        participants: room.state.participants.map(p => ({
          name: p.name,
          isHost: p.isHost,
          teamId: p.teamId,
          connected: p.connected,
          joinedAt: new Date(p.joinedAt).toISOString(),
        })),
      }))
  }

  /** Throttled [METRIC] log line (60s, skipped when nobody is connected). */
  logTelemetry() {
    const counts = this.liveCounts()
    this.telemetry.logIfActive(counts.activePlayers, counts.activeRooms)
  }

  private notePhaseTransition(phaseBefore: RoomState['phase'], room: RoomRecord) {
    const { phase, participants, hostId } = room.state
    const started = phaseBefore === 'lobby' && phase === 'live'
    const completed = phaseBefore !== 'complete' && phase === 'complete'
    if (!started && !completed) return
    if (completed) this.telemetry.matchCompleted()
    // Only one consenting host socket. Never replay on snapshots or reconnect.
    for (const ws of room.sockets.get(hostId) ?? []) {
      if (ws.readyState !== 1 || !this.socketMeta.get(ws)?.auctionMetrics) continue
      try {
        send(ws, {
          type: 'AUCTION_METRIC', event: started ? 'auction_started' : 'auction_completed',
          participants: participants.filter(player => player.teamId).length,
        })
      } catch { /* A closing analytics socket cannot block room updates. */ }
      break
    }
  }

  private createRoom(hostId: string, hostName: string): { state: RoomState; credential: string } {
    const cleanHostId = hostId.trim()
    const hostCredential = issueCredential()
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
      hostCredentialHash: hostCredential.hash,
      participantCredentialHashes: new Map(),
      sockets: new Map(),
      introTimer: null,
      tickTimer: null,
      resultTimer: null,
      lastActivityAt: Date.now(),
    })
    return { state, credential: hostCredential.credential }
  }

  getRoomState(roomCode: string): RoomState | null {
    return this.rooms.get(roomCode.trim().toUpperCase())?.state ?? null
  }

  handleMessage(ws: WebSocket, raw: string) {
    this.telemetry.messageReceived()
    let msg: ClientMessage
    try {
      const parsed: unknown = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid message')
      msg = parsed as ClientMessage
    } catch {
      send(ws, { type: 'ERROR', code: 'BAD_JSON', message: 'Invalid message payload.' })
      return
    }

    if (msg.type === 'PING') {
      send(ws, { type: 'PONG' })
      return
    }

    if (msg.type === 'CREATE_ROOM') {
      const clientId = typeof msg.clientId === 'string' ? msg.clientId.trim() : ''
      if (!clientId || !CLIENT_ID_PATTERN.test(clientId)) {
        send(ws, { type: 'ERROR', code: 'INVALID_CLIENT', message: 'Missing client identifier.' })
        return
      }
      this.detachSocket(ws)
      const created = this.createRoom(clientId, typeof msg.name === 'string' ? msg.name : 'Host')
      const room = this.rooms.get(created.state.roomCode)!
      this.attachSocket(room, clientId, ws, room.hostCredentialHash!, msg.clockUpdates === true, msg.auctionMetrics === true)
      send(ws, {
        type: 'PRIVATE_CREDENTIAL',
        roomCode: created.state.roomCode,
        participantId: clientId,
        role: 'host',
        credential: created.credential,
      })
      this.broadcast(room)
      return
    }

    if (msg.type === 'JOIN_ROOM') {
      const code = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : ''
      const clientId = typeof msg.clientId === 'string' ? msg.clientId.trim() : ''
      if (!code || !clientId || !CLIENT_ID_PATTERN.test(clientId)) {
        send(ws, { type: 'ERROR', code: 'INVALID_JOIN', message: 'Room code and player ID are required.' })
        return
      }
      const room = this.rooms.get(code)
      if (!room) {
        send(ws, { type: 'ERROR', code: 'ROOM_NOT_FOUND', message: `Room ${code} was not found.` })
        return
      }
      const existingParticipant = room.state.participants.find(participant => participant.id === clientId)
      const expectedHash = clientId === room.state.hostId
        ? room.hostCredentialHash
        : room.participantCredentialHashes.get(clientId)
      let credentialToDeliver: string | null = null
      let credentialHashForSocket: string | null = expectedHash ?? null

      if (existingParticipant) {
        if (!verifyCredential(msg.credential, expectedHash)) {
          send(ws, { type: 'ERROR', code: 'AUTHENTICATION_FAILED', message: 'Room credentials could not be verified.' })
          return
        }
      } else {
        // Credentials are bound to the participant ID that received them.
        if (msg.credential !== undefined || clientId === room.state.hostId) {
          send(ws, { type: 'ERROR', code: 'AUTHENTICATION_FAILED', message: 'Room credentials could not be verified.' })
          return
        }
        const issued = issueCredential()
        room.participantCredentialHashes.set(clientId, issued.hash)
        credentialToDeliver = issued.credential
        credentialHashForSocket = issued.hash
        room.state = reducer(room.state, {
          type: 'JOIN_PARTICIPANT',
          participantId: clientId,
          name: typeof msg.name === 'string' ? msg.name : 'Manager',
        })
      }

      this.detachSocket(ws)
      room.lastActivityAt = Date.now()
      if (!credentialHashForSocket) {
        send(ws, { type: 'ERROR', code: 'AUTHENTICATION_FAILED', message: 'Room credentials could not be verified.' })
        return
      }
      this.attachSocket(room, clientId, ws, credentialHashForSocket, msg.clockUpdates === true, msg.auctionMetrics === true)
      if (credentialToDeliver) {
        send(ws, {
          type: 'PRIVATE_CREDENTIAL',
          roomCode: room.state.roomCode,
          participantId: clientId,
          role: 'participant',
          credential: credentialToDeliver,
        })
      }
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

    if (!meta.authenticated) {
      send(ws, { type: 'ERROR', code: 'AUTHENTICATION_FAILED', message: 'Room credentials could not be verified.' })
      return
    }
    const activeCredentialHash = meta.isHost
      ? room.hostCredentialHash
      : room.participantCredentialHashes.get(clientId)
    if (!hashesMatch(meta.credentialHash, activeCredentialHash)) {
      send(ws, { type: 'ERROR', code: 'AUTHENTICATION_FAILED', message: 'Room credentials could not be verified.' })
      return
    }

    const hostOnlyTypes = new Set([
      'SET_MODE',
      'CONFIGURE_PURSE',
      'CONFIGURE_RETAINED_PRICES',
      'CONFIGURE_CLOCK',
      'START',
      'TOGGLE_PAUSE',
      'RESET',
    ])
    if (hostOnlyTypes.has(msg.type) && (!meta.isHost || clientId !== room.state.hostId)) {
      send(ws, { type: 'ERROR', code: 'HOST_ONLY', message: 'Only the room host can change settings or control the auction.' })
      return
    }

    if ((msg.type === 'BID' || msg.type === 'PASS') &&
        msg.lotId !== undefined && msg.lotId !== room.state.lotId) {
      send(ws, { type: 'ERROR', code: 'STALE_LOT', message: 'That lot closed. Check the current player.' })
      return
    }
    const phaseBefore = room.state.phase
    switch (msg.type) {
      case 'LEAVE_ROOM': {
        const participant = room.state.participants.find(p => p.id === clientId)
        // Keep a leading franchise reserved through settlement. Ordinary
        // disconnects also retain claims so reconnecting managers keep them.
        if (participant?.teamId && room.state.leaderId !== participant.teamId) {
          room.state = reducer(room.state, { type: 'SELECT_TEAM', participantId: clientId, teamId: null })
        }
        if (meta.isHost) room.hostCredentialHash = null
        else room.participantCredentialHashes.delete(clientId)
        this.detachParticipantSockets(room, clientId)
        this.syncTimers(room)
        this.broadcast(room)
        return
      }
      case 'SELECT_TEAM':
        room.state = reducer(room.state, { type: 'SELECT_TEAM', participantId: clientId, teamId: msg.teamId })
        break
      case 'SET_NAME': {
        const name = typeof msg.name === 'string' ? msg.name.trim().slice(0, 24) : ''
        if (!name || room.state.phase !== 'lobby') {
          send(ws, { type: 'ERROR', code: 'INVALID_NAME', message: 'Enter a valid display name before the auction starts.' })
          return
        }
        room.state = reducer(room.state, { type: 'SET_PARTICIPANT_NAME', participantId: clientId, name })
        break
      }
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
        if (!room.state.participants.find(p => p.id === room.state.hostId)?.teamId) {
          send(ws, { type: 'ERROR', code: 'HOST_TEAM_REQUIRED', message: 'The host must claim a franchise before starting.' })
          return
        }
        if (!hasValidAuctionSetup(room.state)) {
          send(ws, { type: 'ERROR', code: 'INVALID_AUCTION_SETUP', message: 'Auction setup is incomplete or invalid.' })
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
      case 'BID': {
        if (room.state.introduction) {
          send(ws, { type: 'ERROR', code: 'SET_INTRODUCTION', message: 'Bidding opens after the set introduction.' })
          return
        }
        const beforeBid = room.state
        room.state = reducer(beforeBid, { type: 'BID', actorId: clientId })
        // Give an accepted bid the full first second, irrespective of the previous tick.
        if (room.state !== beforeBid && room.tickTimer) {
          clearInterval(room.tickTimer)
          room.tickTimer = null
        }
        break
      }
      case 'PASS':
        room.state = reducer(room.state, { type: 'PASS', actorId: clientId })
        break
      case 'CHAT':
        room.state = reducer(room.state, { type: 'CHAT', actorId: clientId, text: msg.text })
        break
    }

    this.notePhaseTransition(phaseBefore, room)
    this.syncTimers(room)
    this.broadcast(room)
  }

  handleDisconnect(ws: WebSocket) {
    this.detachSocket(ws)
  }

  private attachSocket(room: RoomRecord, clientId: string, ws: WebSocket, credentialHash: string, clockUpdates: boolean, auctionMetrics: boolean) {
    let set = room.sockets.get(clientId)
    if (!set) {
      set = new Set()
      room.sockets.set(clientId, set)
    }
    set.add(ws)
    this.socketMeta.set(ws, {
      clockUpdates,
      auctionMetrics,
      roomCode: room.state.roomCode,
      clientId,
      authenticated: true,
      isHost: clientId === room.state.hostId,
      credentialHash,
    })
    room.state = reducer(room.state, {
      type: 'SET_PARTICIPANT_CONNECTED',
      participantId: clientId,
      connected: true,
    })
  }

  private detachParticipantSockets(room: RoomRecord, clientId: string) {
    const sockets = room.sockets.get(clientId)
    if (!sockets) return
    room.sockets.delete(clientId)
    for (const socket of sockets) {
      this.socketMeta.delete(socket)
      if (socket.readyState === 1) socket.close(1000, 'Left room')
    }
    room.state = reducer(room.state, {
      type: 'SET_PARTICIPANT_CONNECTED',
      participantId: clientId,
      connected: false,
    })
  }

  private detachSocket(ws: WebSocket, broadcastDisconnect = true) {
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
        if (broadcastDisconnect) this.broadcast(room)
      }
    }
  }

  private clearRoomTimers(room: RoomRecord) {
    if (room.introTimer) {
      clearTimeout(room.introTimer)
      room.introTimer = null
    }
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
      if (room.state.introduction) {
        if (room.tickTimer) {
          clearInterval(room.tickTimer)
          room.tickTimer = null
        }
        if (!room.introTimer) {
          room.introTimer = setTimeout(() => {
            room.introTimer = null
            room.state = reducer(room.state, { type: 'FINISH_INTRODUCTION' })
            this.syncTimers(room)
            this.broadcast(room)
          }, Math.max(0, room.state.introduction.endsAt - Date.now()))
        }
        return
      }
      if (!room.tickTimer) {
        room.tickTimer = setInterval(() => {
          if (room.state.phase !== 'live') {
            this.syncTimers(room)
            return
          }
          const phaseBeforeTick = room.state.phase
          room.state = reducer(room.state, { type: 'TICK' })
          this.notePhaseTransition(phaseBeforeTick, room)
          this.syncTimers(room)
          this.broadcast(room, room.state.phase === 'live')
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
          const phaseBeforeAdvance = room.state.phase
          room.state = reducer(room.state, { type: 'NEXT_LOT' })
          this.notePhaseTransition(phaseBeforeAdvance, room)
          this.syncTimers(room)
          this.broadcast(room)
        }, RESULT_REVEAL_MS)
      }
      return
    }

    this.clearRoomTimers(room)
  }

  private broadcast(room: RoomRecord, clockOnly = false) {
    const serverTime = Date.now()
    const { roomCode, lotId, seconds } = room.state
    const clock: ServerMessage = { type: 'CLOCK', roomCode, lotId, seconds, serverTime }
    const tick = clockOnly ? JSON.stringify(clock) : null
    let snapshot: string | undefined
    for (const sockets of room.sockets.values()) {
      for (const ws of sockets) {
        if (ws.readyState === 1) {
          if (tick && this.socketMeta.get(ws)?.clockUpdates) {
            ws.send(tick)
          } else {
            snapshot ??= JSON.stringify({ type: 'ROOM_STATE', state: { ...room.state, serverTime } } satisfies ServerMessage)
            ws.send(snapshot)
          }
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
