import { CLOCK_PRESETS, DEFAULT_PURSE_SETTINGS, RULES } from '../data/teams'
import { SCORE_CONFIG } from './rules'
import {
  DEFAULT_RETAINED_PRICE_SETTINGS,
  RETAINED_PRICE_FLOOR,
  createModeTeams,
  getModePlayers,
} from '../data/ipl2027'
import type { ChatMessage } from './auctionFeed'
import type {
  Action,
  AuctionLength,
  AuctionMode,
  AuctionState,
  ClockSettings,
  Player,
  PurseSettings,
  RetainedPriceSettings,
  RoomState,
  Team,
} from './types'

const DEFAULT_SEED = 0x1a2b3c4d
const MAX_MESSAGES = 200

export const roundMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100
const currentPlayer = (s: RoomState) => s.players[s.lotIndex]

function random(seed: number): { value: number; seed: number } {
  let next = seed >>> 0
  next ^= next << 13
  next ^= next >>> 17
  next ^= next << 5
  next >>>= 0
  if (next === 0) next = DEFAULT_SEED
  return { value: next / 0x1_0000_0000, seed: next }
}

function randomIndex(seed: number, size: number): { index: number; seed: number } {
  const range = 0xffff_ffff
  const limit = Math.floor(range / size) * size
  let draw = random(seed)
  while (draw.seed - 1 >= limit) draw = random(draw.seed)
  return { index: (draw.seed - 1) % size, seed: draw.seed }
}

function shuffle<T>(items: T[], seed: number): { items: T[]; seed: number } {
  const shuffled = [...items]
  let nextSeed = seed
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const draw = randomIndex(nextSeed, i + 1)
    nextSeed = draw.seed
    const j = draw.index
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return { items: shuffled, seed: nextSeed }
}

function orderPool(playerPool: Player[], seed: number): { items: Player[]; seed: number } {
  let nextSeed = seed
  const marquee = shuffle(playerPool.filter(player => (player.rating ?? 0) >= 93), nextSeed)
  nextSeed = marquee.seed
  const ordered = [...marquee.items]
  const categories: Player['category'][] = ['Capped Indian', 'Capped Overseas', 'Uncapped Indian', 'Uncapped Overseas']
  const roles: Player['role'][] = ['Batter', 'WK-Batter', 'All-rounder', 'Bowler']
  for (const category of categories) {
    for (const role of roles) {
      const group = shuffle(
        playerPool.filter(player => (player.rating ?? 0) < 93 && player.category === category && player.role === role),
        nextSeed,
      )
      nextSeed = group.seed
      ordered.push(...group.items)
    }
  }
  const retained = shuffle(playerPool.filter(player => player.category === 'Retained squad'), nextSeed)
  nextSeed = retained.seed
  ordered.push(...retained.items)
  return { items: ordered, seed: nextSeed }
}

function scratchPlayerPool(retainedPrices: RetainedPriceSettings, length: AuctionLength): Player[] {
  const pool = getModePlayers('scratch', retainedPrices)
  const requested = length === 'quick' ? 100 : length === 'standard' ? 200 : pool.length
  if (requested >= pool.length) return pool
  const stride = pool.length / requested
  return Array.from({ length: requested }, (_, index) => pool[Math.floor(index * stride)])
}




export function fairValue(player: Player, purse: number = RULES.purse): number {
  const score = playerScore(player)
  const { floor, exponent, scale, referencePurse } = SCORE_CONFIG.fairValue
  return roundMoney(floor + (score / 100) ** exponent * scale * (purse / referencePurse))
}

export function playerScore(player: Player): number {
  const components = player.scoreComponents
  if (!components) return Math.max(0, Math.min(100, player.rating ?? 0))
  const isUncapped = player.category.startsWith('Uncapped')
  const hasInternationalHistory = player.internationalCaps?.some(caps => caps > 0)
  const weights = hasInternationalHistory === false
    ? components.ipl === null
      ? SCORE_CONFIG.domesticOnlyNoIplWeights
      : SCORE_CONFIG.domesticOnlyWeights
    : components.ipl === null ? SCORE_CONFIG.noIplWeights : SCORE_CONFIG.weights
  const available = (['international', 'domestic', 'ipl', 'form'] as const)
    .filter(key => components[key] !== null && components[key] !== undefined)
  if (!available.length) return Math.max(0, Math.min(100, player.rating ?? 0))
  const totalWeight = available.reduce((sum, key) => sum + weights[key], 0)
  const score = available.reduce((sum, key) => {
    const matches = components[`${key}Matches` as keyof typeof components] as number | null ?? null
    const shrink = matches === null ? 1 : matches / (matches + SCORE_CONFIG.shrinkageMatches)
    const shrunk = 50 + ((components[key] as number) - 50) * shrink
    return sum + shrunk * weights[key]
  }, 0) / totalWeight
  return Math.round(score * (isUncapped ? SCORE_CONFIG.tierFactor.uncapped : SCORE_CONFIG.tierFactor.capped) * 10) / 10

const lotSeconds = (s: RoomState) => {
  const base = s.clockSettings?.openSeconds ?? RULES.openSeconds
  return s.secondChanceStarted ? Math.ceil(base / 2) : base

}

const bidSeconds = (s: RoomState) => {
  const base = s.clockSettings?.bidSeconds ?? RULES.bidSeconds
  return s.secondChanceStarted ? Math.ceil(base / 2) : base
}

export const isOverseasPlayer = (player: Player) => player.overseas ?? player.category.endsWith('Overseas')

export function nextBidAmount(currentBid: number, basePrice: number): number {
  if (currentBid <= 0) return roundMoney(Math.max(RULES.minPrice, basePrice))
  const increment = RULES.bidLadder.find(step => currentBid < step.below)?.increment ?? 1
  return roundMoney(currentBid + increment)
}

export function bidReserve(team: Team): number {
  return roundMoney(Math.max(0, (team.minSquad - team.players.length - 1) * RULES.minPrice))
}
}

export function getMaxBid(team: Team): number {
  return Math.max(0, roundMoney(team.remaining - bidReserve(team)))
}


function prepareAI(s: AuctionState): AuctionState {
  const player = currentPlayer(s)
  if (!player) return { ...s, ai:{} }
  let seed = s.seed
  const ai: Record<string, number> = {}
  const styleFactor = { aggressive:1.2, balanced:1, value:0.85 } as const
  for (const team of s.teams) {
    if (team.isUser) continue
    const interest = random(seed)
    seed = interest.seed
    if (interest.value < 0.12) {
      ai[team.id] = 0
      continue
    }
    const variation = random(seed)
    seed = variation.seed
    const roleCount = team.players.filter(p => p.role === player.role).length
    const roleNeed = roleCount === 0 ? 1.2 : roleCount < 2 ? 1.05 : 0.8
    const slotsLeft = Math.max(0, team.maxSquad - team.players.length)
    const affordability = Math.max(0, team.remaining - bidReserve(team))
    const purseCap = slotsLeft > 0 ? Math.max(2.5 * team.remaining / slotsLeft, player.basePrice) : 0
    const willingness = fairValue(player, team.purse) * roleNeed * styleFactor[team.style] * (0.75 + variation.value * 0.5)
    ai[team.id] = roundMoney(Math.max(0, Math.min(willingness, purseCap, affordability)))
export function isTeamEligible(team: Team, player: Player, amount: number): boolean {
  return (
    team.players.length < team.maxSquad &&
    (!isOverseasPlayer(player) || team.players.filter(isOverseasPlayer).length < team.maxOverseas) &&
    team.remaining - amount + 0.000001 >= bidReserve(team)
  )
}

function appendMessage(messages: ChatMessage[], entry: Omit<ChatMessage, 'id' | 'ts'>, now = Date.now()): ChatMessage[] {
  const next: ChatMessage = {
    ...entry,
    id: `msg-${now}-${messages.length + 1}`,
    ts: now,
  }
  return [...messages, next].slice(-MAX_MESSAGES)
}

const formatExact = (amount: number) => `₹${roundMoney(amount).toFixed(2)} Cr`

function lotOpenMessage(s: RoomState, player: Player, now: number): ChatMessage[] {
  return appendMessage(
    s.messages,
    {
      type: 'lot',
      playerId: player.id,
      text: `Lot ${String(s.lotIndex + 1).padStart(2, '0')} · ${player.name} (${player.category}) · Base ${formatExact(player.basePrice)}`,
    },
    now,
  )
}

export const getClaimedTeamIds = (s: RoomState): Set<string> =>
  new Set(s.participants.map(p => p.teamId).filter((id): id is string => Boolean(id)))

export const getParticipant = (s: RoomState, participantId: string) =>
  s.participants.find(p => p.id === participantId) ?? null

export const getParticipantByTeam = (s: RoomState, teamId: string | null) =>
  teamId ? s.participants.find(p => p.teamId === teamId) ?? null : null

export function createInitialRoomState(options: {
  roomCode?: string
  hostId: string
  hostName: string
  seed?: number
  mode?: AuctionMode
  purseSettings?: PurseSettings
  retainedPriceSettings?: RetainedPriceSettings
  clockSettings?: ClockSettings
  now?: number
}): RoomState {
  const seed = options.seed ?? DEFAULT_SEED
  const mode = options.mode ?? 'scratch'
  const purseSettings = options.purseSettings ?? DEFAULT_PURSE_SETTINGS
  const retainedPriceSettings = options.retainedPriceSettings ?? DEFAULT_RETAINED_PRICE_SETTINGS
  const clockSettings = options.clockSettings ?? CLOCK_PRESETS.standard
  const now = options.now ?? Date.now()

  const selectedPool =
    mode === 'scratch'
      ? scratchPlayerPool(retainedPriceSettings, purseSettings.auctionLength ?? 'full')
      : getModePlayers(mode, retainedPriceSettings)
  const ordered = orderPool(selectedPool, seed)

  return {
    roomCode: options.roomCode ?? 'LOCAL1',
    hostId: options.hostId,
    participants: [
      {
        id: options.hostId,
        name: options.hostName.trim() || 'Host',
        teamId: null,
        isHost: true,
        connected: true,
        joinedAt: now,
      },
    ],
    teams: createModeTeams(mode, purseSettings),
    players: ordered.items,
    phase: 'lobby',
    lotIndex: 0,
    currentBid: 0,
    leaderId: null,
    seconds: clockSettings.openSeconds,
    maxSeconds: clockSettings.openSeconds,
    bidHistory: [],
    results: [],
    passedTeamIds: [],
    announcement: null,
    hammer: 0,
    seed: ordered.seed,
    unsoldPlayers: [],
    secondChanceStarted: false,
    purseSettings: { ...purseSettings, teamPurses: { ...purseSettings.teamPurses } },
    retainedPriceSettings: { ...retainedPriceSettings, prices: { ...retainedPriceSettings.prices } },
    clockSettings: { ...clockSettings },
    mode,
    messages: [
      {
        id: `msg-${now}-0`,
        type: 'system',
        text: `${options.hostName.trim() || 'Host'} created room ${options.roomCode ?? 'LOCAL1'}. Pick a franchise to begin.`,
        ts: now,
      },
    ],
  }
}

function nextLot(s: RoomState, soldTo: string | null, price: number, now = Date.now()): RoomState {
  const player = currentPlayer(s)
  if (!player) return s
  const finalPrice = roundMoney(price)
  const result = { player, soldTo, price: finalPrice }
  const teams = soldTo
    ? s.teams.map(team =>
        team.id === soldTo
          ? {
              ...team,
              remaining: roundMoney(team.remaining - finalPrice),
              players: [...team.players, { ...player, purchasePrice: finalPrice }],
            }
          : team,
      )
    : s.teams
  const soldTeam = soldTo ? teams.find(t => t.id === soldTo) : null
  const results = [...s.results, result]
  const lotIndex = s.lotIndex + 1
  const messages = appendMessage(
    s.messages,
    soldTo
      ? {
          type: 'sold',
          teamId: soldTo,
          playerId: player.id,
          amount: finalPrice,
          text: `${player.name} sold to ${soldTeam?.short ?? soldTo} for ${formatExact(finalPrice)}`,
        }
      : {
          type: 'unsold',
          playerId: player.id,
          text: `${player.name} went unsold`,
        },
    now,
  )

  return {
    ...s,
    teams,
    results,
    lotIndex,
    phase: 'result',
    currentBid: 0,
    leaderId: null,
    seconds: lotSeconds(s),
    maxSeconds: lotSeconds(s),
    bidHistory: [],
    passedTeamIds: [],
    unsoldPlayers: !soldTo && !s.secondChanceStarted ? [...s.unsoldPlayers, player] : s.unsoldPlayers,
    hammer: s.hammer + 1,
    announcement: soldTo
      ? { text: `${player.name} SOLD to ${soldTeam?.short} for ${formatExact(finalPrice)}`, type: 'sold' }
      : { text: `${player.name} goes UNSOLD`, type: 'unsold' },
    messages,
  }
}

function placeBid(s: RoomState, teamId: string, now = Date.now()): RoomState {
  if (teamId === s.leaderId || s.passedTeamIds.includes(teamId)) return s
  const player = currentPlayer(s)
  const team = s.teams.find(t => t.id === teamId)
  if (!team || !player) return s
  const amount = nextBidAmount(s.currentBid, player.basePrice)
  if (!isTeamEligible(team, player, amount)) return s

  return {
    ...s,
    currentBid: amount,
    leaderId: teamId,
    seconds: bidSeconds(s),
    maxSeconds: bidSeconds(s),
    bidHistory: [...s.bidHistory, { teamId, amount, at: s.hammer * 1000 + s.bidHistory.length }],
    announcement: null,
    messages: appendMessage(
      s.messages,
      { type: 'bid', teamId, playerId: player.id, amount, text: `${team.short} bid ${formatExact(amount)}` },
      now,
    ),
  }
}

function resetToLobby(s: RoomState, mode: AuctionMode, now: number, systemText?: string): RoomState {
  const selectedPool =
    mode === 'scratch'
      ? scratchPlayerPool(s.retainedPriceSettings, s.purseSettings.auctionLength ?? 'full')
      : getModePlayers(mode, s.retainedPriceSettings)
  const ordered = orderPool(selectedPool, DEFAULT_SEED)
  const messages = systemText
    ? appendMessage(s.messages, { type: 'system', text: systemText }, now)
    : s.messages

  return {
    ...s,
    mode,
    teams: createModeTeams(mode, s.purseSettings),
    players: ordered.items,
    phase: 'lobby',
    lotIndex: 0,
    currentBid: 0,
    leaderId: null,
    seconds: s.clockSettings.openSeconds,
    maxSeconds: s.clockSettings.openSeconds,
    bidHistory: [],
    results: [],
    passedTeamIds: [],
    announcement: null,
    hammer: 0,
    seed: ordered.seed,
    unsoldPlayers: [],
    secondChanceStarted: false,
    messages,
  }
}

export function reducer(s: RoomState, action: Action): RoomState {
  const now = 'now' in action && action.now ? action.now : Date.now()
  switch (action.type) {
    case 'JOIN_PARTICIPANT': {
      const cleanName = action.name.trim().slice(0, 24) || 'Manager'
      const existing = s.participants.find(p => p.id === action.participantId)
      if (existing) {
        return {
          ...s,
          participants: s.participants.map(p =>
            p.id === action.participantId ? { ...p, name: cleanName, connected: true } : p,
          ),
        }
      }
      const nextParticipant = {
        id: action.participantId,
        name: cleanName,
        teamId: null,
        isHost: action.participantId === s.hostId,
        connected: true,
        joinedAt: now,
      }
      return {
        ...s,
        participants: [...s.participants, nextParticipant],
        messages: appendMessage(s.messages, { type: 'system', text: `${cleanName} joined the room` }, now),
      }
    }

    case 'SET_PARTICIPANT_CONNECTED':
      return {
        ...s,
        participants: s.participants.map(p =>
          p.id === action.participantId ? { ...p, connected: action.connected } : p,
        ),
      }

    case 'SELECT_TEAM': {
      if (s.phase !== 'lobby') return s
      const participant = s.participants.find(p => p.id === action.participantId)
      if (!participant) return s
      if (action.teamId === null) {
        if (!participant.teamId) return s
        return {
          ...s,
          participants: s.participants.map(p => (p.id === action.participantId ? { ...p, teamId: null } : p)),
        }
      }
      if (!s.teams.some(t => t.id === action.teamId)) return s
      const takenByOther = s.participants.some(p => p.id !== action.participantId && p.teamId === action.teamId)
      if (takenByOther) return s
      const team = s.teams.find(t => t.id === action.teamId)!
      return {
        ...s,
        participants: s.participants.map(p =>
          p.id === action.participantId ? { ...p, teamId: action.teamId } : p,
        ),
        messages: appendMessage(
          s.messages,
          { type: 'system', teamId: team.id, text: `${participant.name} claimed ${team.short}` },
          now,
        ),
      }
    }

    case 'SET_MODE': {
      if (action.actorId !== s.hostId || s.phase !== 'lobby') return s
      return resetToLobby(
        s,
        action.mode,
        now,
        `Host switched mode to ${action.mode === 'mini-2027' ? 'Mini Auction 2027' : 'Start From Scratch'}`,
      )
    }

    case 'CONFIGURE_PURSE': {
      if (action.actorId !== s.hostId || s.phase !== 'lobby' || s.mode !== 'scratch') return s
      const clampPurse = (amount: number) =>
        Number.isFinite(amount) ? roundMoney(Math.max(100, Math.min(180, amount))) : DEFAULT_PURSE_SETTINGS.commonPurse
      const enteringIndividual = s.purseSettings.mode === 'common' && action.settings.mode === 'individual'
      const hasIndividualEdits = s.teams.some(team => action.settings.teamPurses[team.id] !== s.purseSettings.teamPurses[team.id])
      const settings: PurseSettings = {
        mode: action.settings.mode === 'individual' ? 'individual' : 'common',
        commonPurse: clampPurse(action.settings.commonPurse),
        teamPurses: Object.fromEntries(
          s.teams.map(team => [
            team.id,
            clampPurse(
              enteringIndividual && !hasIndividualEdits
                ? team.purse
                : action.settings.teamPurses[team.id] ?? action.settings.commonPurse,
            ),
          ]),
        ),
        auctionLength:
          action.settings.auctionLength === 'quick' || action.settings.auctionLength === 'standard'
            ? action.settings.auctionLength
            : 'full',
      }
      const teams = s.teams.map(team => {
        const purse = settings.mode === 'common' ? settings.commonPurse : settings.teamPurses[team.id]
        return { ...team, purse, remaining: purse }
      })
      const lengthChanged = settings.auctionLength !== s.purseSettings.auctionLength
      const pool = lengthChanged
        ? orderPool(scratchPlayerPool(s.retainedPriceSettings, settings.auctionLength), DEFAULT_SEED)
        : null
      return {
        ...s,
        purseSettings: settings,
        teams,
        ...(pool ? { players: pool.items, seed: pool.seed, lotIndex: 0 } : {}),
      }
    }

    case 'CONFIGURE_RETAINED_PRICES': {
      if (action.actorId !== s.hostId || s.phase !== 'lobby' || s.mode !== 'scratch') return s
      const clampPrice = (price: number) =>
        Number.isFinite(price)
          ? roundMoney(Math.max(RETAINED_PRICE_FLOOR, Math.min(2, price)))
          : DEFAULT_RETAINED_PRICE_SETTINGS.defaultPrice
      const settings: RetainedPriceSettings = {
        mode: action.settings.mode === 'manual' ? 'manual' : 'default',
        defaultPrice: clampPrice(action.settings.defaultPrice),
        prices: Object.fromEntries(Object.entries(action.settings.prices).map(([id, price]) => [id, clampPrice(price)])),
      }
      return {
        ...s,
        retainedPriceSettings: settings,
        players: orderPool(scratchPlayerPool(settings, s.purseSettings.auctionLength), s.seed).items,
        lotIndex: 0,
        currentBid: 0,
        leaderId: null,
      }
    }

    case 'CONFIGURE_CLOCK': {
      if (action.actorId !== s.hostId || s.phase !== 'lobby') return s
      const preset = CLOCK_PRESETS[action.settings.preset] ?? CLOCK_PRESETS.standard
      return {
        ...s,
        clockSettings: { ...preset },
        seconds: preset.openSeconds,
        maxSeconds: preset.openSeconds,
      }
    }

    case 'START': {
      if (action.actorId !== s.hostId || s.phase !== 'lobby') return s
      if (getClaimedTeamIds(s).size === 0) return s
      const firstPlayer = s.players[0]
      const openSecs = lotSeconds(s)
      const withAnnouncement: RoomState = {
        ...s,
        phase: 'live',
        seconds: openSecs,
        maxSeconds: openSecs,
        passedTeamIds: [],
        announcement: { text: 'The auction is live. Let the bidding begin.', type: 'info' },
        messages: appendMessage(s.messages, { type: 'system', text: 'Host started the auction!' }, now),
      }
      return firstPlayer
        ? { ...withAnnouncement, messages: lotOpenMessage(withAnnouncement, firstPlayer, now) }
        : withAnnouncement
    }

    case 'TOGGLE_PAUSE': {
      if (action.actorId !== s.hostId) return s
      if (s.phase === 'live') {
        return {
          ...s,
          phase: 'paused',
          messages: appendMessage(s.messages, { type: 'system', text: 'Host paused the auction' }, now),
        }
      }
      if (s.phase === 'paused') {
        return {
          ...s,
          phase: 'live',
          messages: appendMessage(s.messages, { type: 'system', text: 'Host resumed the auction' }, now),
        }
      }
      return s
    }

    case 'RESET': {
      if (action.actorId !== s.hostId) return s
      return resetToLobby(s, s.mode, now, 'Host reset the auction room to the lobby')
    }

    case 'NEXT_LOT': {
      if (s.phase !== 'result') return s
      const claimed = getClaimedTeamIds(s)
      const activeTeams = s.teams.filter(team => claimed.has(team.id))
      if (activeTeams.length > 0 && activeTeams.every(team => team.players.length >= team.maxSquad)) {
        return {
          ...s,
          phase: 'complete',
          announcement: null,
          messages: appendMessage(s.messages, { type: 'system', text: 'All active squads are full. Auction complete!' }, now),
        }
      }
      if (s.lotIndex >= s.players.length) {
        if (!s.secondChanceStarted && s.unsoldPlayers.length) {
          const updatedPool = [...s.players, ...s.unsoldPlayers]
          const nextState: RoomState = {
            ...s,
            players: updatedPool,
            unsoldPlayers: [],
            secondChanceStarted: true,
            phase: 'live',
            announcement: { text: 'Accelerated Round: Unsold players return', type: 'info' },
            passedTeamIds: [],
            seconds: Math.ceil(s.clockSettings.openSeconds / 2),
            maxSeconds: Math.ceil(s.clockSettings.openSeconds / 2),
            messages: appendMessage(s.messages, { type: 'system', text: 'Accelerated round: unsold players return' }, now),
          }
          const nextPlayer = updatedPool[s.lotIndex]
          return nextPlayer ? { ...nextState, messages: lotOpenMessage(nextState, nextPlayer, now) } : nextState
        }
        return {
          ...s,
          phase: 'complete',
          announcement: null,
          messages: appendMessage(s.messages, { type: 'system', text: 'Auction complete!' }, now),
        }
      }
      const openSecs = lotSeconds(s)
      const nextPlayer = s.players[s.lotIndex]
      const nextState: RoomState = {
        ...s,
        phase: 'live',
        announcement: null,
        passedTeamIds: [],
        seconds: openSecs,
        maxSeconds: openSecs,
      }
      return nextPlayer ? { ...nextState, messages: lotOpenMessage(nextState, nextPlayer, now) } : nextState
    }

    case 'BID': {
      if (s.phase !== 'live') return s
      const participant = s.participants.find(p => p.id === action.actorId)
      if (!participant?.teamId) return s
      return placeBid(s, participant.teamId, now)
    }

    case 'PASS': {
      if (s.phase !== 'live') return s
      const participant = s.participants.find(p => p.id === action.actorId)
      const player = currentPlayer(s)
      if (!participant?.teamId || !player) return s
      if (s.leaderId === participant.teamId || s.passedTeamIds.includes(participant.teamId)) return s
      const team = s.teams.find(t => t.id === participant.teamId)
      if (!team) return s

      const passedTeamIds = [...s.passedTeamIds, participant.teamId]
      const nextState: RoomState = {
        ...s,
        passedTeamIds,
        messages: appendMessage(
          s.messages,
          { type: 'pass', teamId: team.id, playerId: player.id, text: `${team.short} passed` },
          now,
        ),
      }

      // Smart resolution: if no remaining un-passed active team can bid higher, settle immediately
      const claimed = getClaimedTeamIds(s)
      const nextAmount = nextBidAmount(s.currentBid, player.basePrice)
      const remainingChallengers = s.teams.filter(
        candidate =>
          claimed.has(candidate.id) &&
          candidate.id !== s.leaderId &&
          !passedTeamIds.includes(candidate.id) &&
          isTeamEligible(candidate, player, nextAmount),
      )

      if (remainingChallengers.length === 0) {
        return nextLot(nextState, s.leaderId, s.currentBid, now)
      }
      return nextState
    }

    case 'CHAT': {
      const participant = s.participants.find(p => p.id === action.actorId)
      const trimmed = action.text.trim().slice(0, 300)
      if (!participant || !trimmed) return s
      return {
        ...s,
        messages: appendMessage(
          s.messages,
          {
            type: 'chat',
            teamId: participant.teamId ?? undefined,
            senderName: participant.name,
            text: trimmed,
          },
          now,
        ),
      }
    }

    case 'TICK': {
      if (s.phase !== 'live') return s
      if (s.seconds > 1) return { ...s, seconds: s.seconds - 1 }
      return nextLot(s, s.leaderId, s.currentBid, now)
    }

    case 'CLEAR_ANNOUNCEMENT':
      return { ...s, announcement: null }
  }
}

export const getCurrentPlayer = (s: RoomState) => s.players[s.lotIndex] ?? null
export const getTeam = (s: RoomState, id: string | null) => s.teams.find(t => t.id === id) ?? null

export function getBidEligibility(s: RoomState, teamId: string | null): { allowed: boolean; reason: string | null } {
  const player = getCurrentPlayer(s)
  if (!player) return { allowed: false, reason: 'No active lot' }
  if (!teamId) return { allowed: false, reason: 'Claim a franchise to bid' }
  const team = getTeam(s, teamId)
  if (!team) return { allowed: false, reason: 'Franchise not found' }
  if (s.phase === 'paused') return { allowed: false, reason: 'Auction paused' }
  if (s.phase !== 'live') return { allowed: false, reason: 'Bidding closed' }
  if (s.passedTeamIds.includes(teamId)) return { allowed: false, reason: 'You passed' }
  if (s.leaderId === teamId) return { allowed: false, reason: 'You lead' }
  if (team.players.length >= team.maxSquad) return { allowed: false, reason: 'Squad full' }
  if (isOverseasPlayer(player) && team.players.filter(isOverseasPlayer).length >= team.maxOverseas) {
    return { allowed: false, reason: 'Overseas limit reached' }
  }
  const amount = nextBidAmount(s.currentBid, player.basePrice)
  if (team.remaining - amount + 0.000001 < bidReserve(team)) {
    return { allowed: false, reason: 'Reserve needed for min squad' }
  }
  return { allowed: true, reason: null }
}

export const canTeamBid = (s: RoomState, teamId: string | null) => getBidEligibility(s, teamId).allowed

export function getCallout(s: RoomState): string | null {
  if (s.phase !== 'live' || !s.leaderId) return null
  if (s.seconds <= 2) return 'FINAL CALL'
  if (s.seconds <= 4) return 'GOING TWICE'
  if (s.seconds <= 6) return 'GOING ONCE'
  return null
}

export function getAuctionAnalytics(s: RoomState) {
  const claimed = getClaimedTeamIds(s)
  const scopedTeams = claimed.size > 0 ? s.teams.filter(t => claimed.has(t.id)) : s.teams
  const teamReports = scopedTeams
    .map(team => {
      const spend = roundMoney(team.purse - team.remaining)
      const ratingTotal = team.players.reduce((sum, player) => sum + (player.rating ?? 0), 0)
      return {
        team,
        ownerName: getParticipantByTeam(s, team.id)?.name ?? null,
        spend,
        averageRating: team.players.length ? Math.round((ratingTotal / team.players.length) * 10) / 10 : 0,
        overseasCount: team.players.filter(isOverseasPlayer).length,
        squadComplete: team.players.length >= team.minSquad,
      }
    })
    .sort(
      (a, b) =>
        b.averageRating - a.averageRating ||
        b.team.players.length - a.team.players.length ||
        a.team.short.localeCompare(b.team.short),
    )

  const highestSale = s.results.reduce<(typeof s.results)[number] | null>(
    (highest, result) => (result.soldTo && (!highest || result.price > highest.price) ? result : highest),
    null,
  )

<<<<<<< HEAD
export function getAuctionAnalytics(s: AuctionState) {
  const teamReports = s.teams.map(team => {
    const spend = roundMoney(team.purse - team.remaining)
    const byScore = [...team.players].sort((a, b) => playerScore(b) - playerScore(a))
    const overseasFirst = byScore.filter(player => !isOverseasPlayer(player))
    const overseas = byScore.filter(isOverseasPlayer)
    const wk = byScore.find(player => player.role === 'WK-Batter')
    const bowlers = byScore.filter(player => player.role === 'Bowler' || player.role === 'All-rounder')
    const chosen: Player[] = []
    const add = (player: Player) => {
      if (chosen.length < 11 && !chosen.some(candidate => candidate.id === player.id)
          && (!isOverseasPlayer(player) || chosen.filter(isOverseasPlayer).length < RULES.maxOverseasXI)) chosen.push(player)
    }
    if (wk) add(wk)
    for (const player of bowlers) add(player)
    for (const player of overseasFirst) add(player)
    for (const player of overseas) add(player)
    const bestXI = chosen.slice(0, 11)
    const bowlingOptions = bestXI.filter(player => player.role === 'Bowler' || player.role === 'All-rounder').length
    const overseasCount = bestXI.filter(isOverseasPlayer).length
    const validXI = bestXI.length === 11 && bestXI.some(player => player.role === 'WK-Batter')
      && bowlingOptions >= 5 && overseasCount <= RULES.maxOverseasXI
    const bench = byScore.filter(player => !bestXI.some(candidate => candidate.id === player.id)).slice(0, 5)
    const average = (players: Player[]) => players.length ? players.reduce((sum, player) => sum + playerScore(player), 0) / players.length : 0
    const balance = validXI ? 100 : null
    const teamRating = validXI ? roundMoney(average(bestXI) * 0.8 + average(bench) * 0.1 + (balance ?? 0) * 0.1) : null
    const reasons = [
      bestXI.some(player => player.role === 'WK-Batter') ? 'wicketkeeper in the XI' : 'no wicketkeeper available',
      `${bowlingOptions} bowling options`,
      `${overseasCount} overseas in the XI`,
    ]
    return {
      team,
      spend,
      averageRating:teamRating,
      bestXI,
      validXI,
      reasons,
      overseasCount:team.players.filter(isOverseasPlayer).length,
      squadComplete:team.players.length >= team.minSquad,
    }
  }).sort((a, b) => (b.averageRating ?? -1) - (a.averageRating ?? -1) || b.team.players.length - a.team.players.length || a.team.short.localeCompare(b.team.short))
  const highestSale = s.results.reduce<typeof s.results[number] | null>((highest, result) => result.soldTo && (!highest || result.price > highest.price) ? result : highest, null)
=======
>>>>>>> recovery-multiplayer
  return {
    teams: teamReports,
    totalSpend: roundMoney(teamReports.reduce((sum, report) => sum + report.spend, 0)),
    highestSale,
    soldCount: s.results.filter(result => result.soldTo).length,
    unsoldCount: s.results.filter(result => !result.soldTo).length,
    incompleteSquads: teamReports.filter(report => !report.squadComplete).length,
  }
}
<<<<<<< HEAD

export function simulateSeason(reports: ReturnType<typeof getAuctionAnalytics>['teams'], seed = 0x51ea50): Array<{ teamId: string; expectedWins: number; playoffRate: number; championRate: number }> {
  const eligibleReports = reports.filter(report => report.averageRating !== null)
  const samples = 1000
  const playoffs = new Map(eligibleReports.map(report => [report.team.id, 0]))
  const titles = new Map(eligibleReports.map(report => [report.team.id, 0]))
  const expected = new Map(eligibleReports.map(report => [report.team.id, 0]))
  const probability = (a: number, b: number) => 1 / (1 + Math.exp(-(a - b) / 12))
  for (let sample = 0; sample < samples; sample += 1) {
    const seasonWins = new Map(eligibleReports.map(report => [report.team.id, 0]))
    let state = (seed + sample * 0x9e3779b9) >>> 0
    const randomValue = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 0x1_0000_0000 }
    for (let i = 0; i < eligibleReports.length; i += 1) for (let j = i + 1; j < eligibleReports.length; j += 1) {
      const a = eligibleReports[i]
      const b = eligibleReports[j]
      const distance = Math.min(j - i, eligibleReports.length - (j - i))
      const matches = distance <= 3 || distance === 5 ? 2 : 0
      for (let match = 0; match < matches; match += 1) {
        const winner = randomValue() < probability(a.averageRating ?? 0, b.averageRating ?? 0) ? a : b
        seasonWins.set(winner.team.id, (seasonWins.get(winner.team.id) ?? 0) + 1)
      }
    }
    for (const [id, count] of seasonWins) expected.set(id, (expected.get(id) ?? 0) + count / samples)
    const table = [...eligibleReports].sort((a, b) => (seasonWins.get(b.team.id) ?? 0) - (seasonWins.get(a.team.id) ?? 0) || a.team.short.localeCompare(b.team.short))
    const topFour = table.slice(0, 4)
    for (const team of topFour) playoffs.set(team.team.id, (playoffs.get(team.team.id) ?? 0) + 1)
    const q1Winner = randomValue() < probability(topFour[0].averageRating ?? 0, topFour[1].averageRating ?? 0) ? topFour[0] : topFour[1]
    const eliminatorWinner = randomValue() < probability(topFour[2].averageRating ?? 0, topFour[3].averageRating ?? 0) ? topFour[2] : topFour[3]
    const q2Loser = q1Winner === topFour[0] ? topFour[1] : topFour[0]
    const q2Winner = randomValue() < probability(eliminatorWinner.averageRating ?? 0, q2Loser.averageRating ?? 0) ? eliminatorWinner : q2Loser
    const champion = randomValue() < probability(q1Winner.averageRating ?? 0, q2Winner.averageRating ?? 0) ? q1Winner : q2Winner
    titles.set(champion.team.id, (titles.get(champion.team.id) ?? 0) + 1)
  }
  return eligibleReports.map(report => ({ teamId:report.team.id, expectedWins:Math.round((expected.get(report.team.id) ?? 0) * 10) / 10, playoffRate:(playoffs.get(report.team.id) ?? 0) / samples, championRate:(titles.get(report.team.id) ?? 0) / samples }))
}

export function pickSeededAITeamId(s: AuctionState): string | null {
  const candidates = getEligibleAITeamIds(s)
  if (!candidates.length) return null
  const draw = randomIndex(random(s.seed).seed, candidates.length)
  return candidates[draw.index]
}
=======
>>>>>>> recovery-multiplayer
