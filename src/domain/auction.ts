import { allocateMiniSets, allocateScratchSets, isMarqueeSet, officialSetCode } from '../data/auctionSets.ts'
import { SET_INTRO_DURATION_MS } from './setIntroduction.ts'
import { CLOCK_PRESETS, DEFAULT_PURSE_SETTINGS, RULES } from '../data/teams.ts'
import { SCORE_CONFIG } from './rules.ts'
import {
  DEFAULT_RETAINED_PRICE_SETTINGS,
  RETAINED_PRICE_FLOOR,
  createModeTeams,
  getModePlayers,
} from '../data/ipl2027.ts'
import type { ChatMessage } from './auctionFeed'
import type {
  Action,
  AuctionLength,
  AuctionMode,
  ClockSettings,
  Player,
  PurseSettings,
  RetainedPriceSettings,
  RoomState,
  Team,
} from './types.ts'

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

export function getPlayerPhaseLabel(player: Player): string {
  switch (player.category) {
    case 'Capped Indian':
      return 'Capped Indian'
    case 'Capped Overseas':
      return 'Capped Overseas'
    case 'Uncapped Indian':
    case 'Uncapped Overseas':
      return 'Uncapped'
    case 'Retained squad':
      return 'Retained squad'
    default:
      return player.category
  }
}

export function getPlayerSetLabel(player: Player): string {
  const code = officialSetCode(player)
  if (code) return code
  if (
    player.category === 'Retained squad' ||
    player.basePriceSource === 'custom-retained-start' ||
    player.basePriceSource === 'retained-contract'
  ) {
    return 'Retained squad'
  }
  return getPlayerPhaseLabel(player)
}

function orderPool(playerPool: Player[], seed: number): { items: Player[]; seed: number } {
  // Sets run in official list order (first appearance in the pool), each set
  // appended as one contiguous block. Players keep pool order inside the set;
  // the actual draw happens during the auction (see drawFromCurrentSet), so
  // teams can see the current set's roster without the draw order being known.
  const groups = new Map<string, Player[]>()
  for (const player of playerPool) {
    const label = getPlayerSetLabel(player)
    const group = groups.get(label)
    if (group) group.push(player)
    else groups.set(label, [player])
  }
  return { items: [...groups.values()].flat(), seed }
}

/**
 * Draws the lot at `index` randomly from the still-unstarted players of the
 * set that `index` belongs to, by swapping the drawn player into place.
 * Uses the room seed (advanced on every draw) so the reducer stays pure.
 */
function drawFromCurrentSet(
  players: Player[],
  index: number,
  seed: number,
): { players: Player[]; seed: number } {
  if (index < 0 || index >= players.length) return { players, seed }
  const label = getPlayerSetLabel(players[index]!)
  let end = index + 1
  while (end < players.length && getPlayerSetLabel(players[end]!) === label) end += 1
  if (end - index <= 1) return { players, seed }

  const draw = randomIndex(seed, end - index)
  const pick = index + draw.index
  if (pick === index) return { players, seed: draw.seed }
  const drawn = [...players]
  const picked = drawn[pick]!
  drawn[pick] = drawn[index]!
  drawn[index] = picked
  return { players: drawn, seed: draw.seed }
}

function scratchPlayerPool(retainedPrices: RetainedPriceSettings, length: AuctionLength): Player[] {
  const pool = allocateScratchSets(getModePlayers('scratch', retainedPrices))
  const requested = length === 'quick' ? 100 : length === 'standard' ? 200 : pool.length
  if (requested >= pool.length) return pool
  const marquee = pool.filter(player => isMarqueeSet(player.set))
  const regular = pool.slice(marquee.length)
  const slots = requested - marquee.length
  const stride = regular.length / slots
  return [...marquee, ...Array.from({ length: slots }, (_, index) => regular[Math.floor(index * stride)])]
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
}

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

export function getMaxBid(team: Team): number {
  return Math.max(0, roundMoney(team.remaining - bidReserve(team)))
}

function upcomingStartIndex(s: RoomState): number {
  if (s.phase === 'live' || s.phase === 'paused') return Math.max(0, s.lotIndex + 1)
  return Math.max(0, s.lotIndex)
}

export type UpcomingPlayer = { player: Player; lotNumber: number; index: number }

export function getUpcomingPlayers(s: RoomState, limit?: number): UpcomingPlayer[] {
  const start = upcomingStartIndex(s)
  const end = limit === undefined ? s.players.length : Math.min(s.players.length, start + Math.max(0, limit))
  return s.players.slice(start, end).map((player, offset) => ({
    player,
    index: start + offset,
    lotNumber: start + offset + 1,
  }))
}

export type NextSetInfo = {
  /** Normalised set code of the next lot (e.g. "BA1", "Retained squad"). */
  label: string | null
  phaseLabel: string | null
  setLabel: string | null
  players: UpcomingPlayer[]
  remainingCount: number
  following: { label: string; phaseLabel: string; setLabel: string; count: number; firstPlayer: Player } | null
}

export function getNextSetPlayers(s: RoomState): NextSetInfo {
  const upcoming = getUpcomingPlayers(s)
  const first = upcoming[0]
  if (!first) return { label: null, phaseLabel: null, setLabel: null, players: [], remainingCount: 0, following: null }

  const label = getPlayerSetLabel(first.player)
  const phaseLabel = getPlayerPhaseLabel(first.player)
  const players: UpcomingPlayer[] = []
  for (const entry of upcoming) {
    if (getPlayerSetLabel(entry.player) !== label) break
    players.push(entry)
  }

  const followingEntry = upcoming[players.length]
  let following: NextSetInfo['following'] = null
  if (followingEntry) {
    const followingLabel = getPlayerSetLabel(followingEntry.player)
    let count = 0
    for (const entry of upcoming.slice(players.length)) {
      if (getPlayerSetLabel(entry.player) !== followingLabel) break
      count += 1
    }
    following = {
      label: followingLabel,
      phaseLabel: getPlayerPhaseLabel(followingEntry.player),
      setLabel: followingLabel,
      count,
      firstPlayer: followingEntry.player,
    }
  }

  return {
    label,
    phaseLabel,
    setLabel: label,
    players,
    remainingCount: players.length,
    following,
  }
}

export type AuctionSetInfo = {
  label: string
  phaseLabel: string
  phaseLabels: string[]
  count: number
  /** 1-based lot range in the current queue. */
  startLot: number
  endLot: number
}

/** Every set in this room's pool, in auction order, with its lot range. */
export function getAuctionSets(s: RoomState): AuctionSetInfo[] {
  const byLabel = new Map<string, AuctionSetInfo>()
  s.players.forEach((player, index) => {
    const label = getPlayerSetLabel(player)
    const phase = getPlayerPhaseLabel(player)
    let set = byLabel.get(label)
    if (!set) {
      set = { label, phaseLabel: phase, phaseLabels: [phase], count: 0, startLot: index + 1, endLot: index + 1 }
      byLabel.set(label, set)
    }
    set.count += 1
    set.endLot = index + 1
    if (!set.phaseLabels.includes(phase)) {
      set.phaseLabels.push(phase)
      set.phaseLabel = set.phaseLabels.join(' · ')
    }
  })
  return [...byLabel.values()]
}

export type CurrentSetPlayerStatus = 'current' | 'sold' | 'unsold' | 'remaining'

export type CurrentSetInfo = {
  label: string | null
  phaseLabel: string | null
  phaseLabels: string[]
  totalCount: number
  /** Players in this set not yet auctioned (excludes the current lot). */
  remainingCount: number
  soldCount: number
  unsoldCount: number
  currentPlayer: Player | null
  players: { player: Player; index: number; status: CurrentSetPlayerStatus; price?: number }[]
}

/**
 * The set currently being auctioned: every member of that set (in queue
 * order) with its status. Teams can use this to see exactly which players
 * are in the current set; the next draw among `remaining` players is random.
 */
export function getCurrentSetInfo(s: RoomState): CurrentSetInfo {
  const empty: CurrentSetInfo = {
    label: null,
    phaseLabel: null,
    phaseLabels: [],
    totalCount: 0,
    remainingCount: 0,
    soldCount: 0,
    unsoldCount: 0,
    currentPlayer: null,
    players: [],
  }
  if (!s.players.length) return empty

  const anchorRaw =
    s.phase === 'live' || s.phase === 'paused'
      ? s.lotIndex
      : s.phase === 'result'
        ? Math.max(0, s.lotIndex - 1)
        : s.phase === 'complete'
          ? Math.min(s.lotIndex, s.players.length - 1)
          : 0
  const anchor = Math.max(0, Math.min(anchorRaw, s.players.length - 1))
  const label = getPlayerSetLabel(s.players[anchor]!)

  let start = anchor
  while (start > 0 && getPlayerSetLabel(s.players[start - 1]!) === label) start -= 1
  let end = anchor + 1
  while (end < s.players.length && getPlayerSetLabel(s.players[end]!) === label) end += 1

  const players = s.players.slice(start, end).map((player, offset) => {
    const index = start + offset
    if (index < s.results.length) {
      const result = s.results[index]!
      return {
        player,
        index,
        status: (result.soldTo ? 'sold' : 'unsold') as CurrentSetPlayerStatus,
        price: result.price,
      }
    }
    if ((s.phase === 'live' || s.phase === 'paused') && index === s.lotIndex) {
      return { player, index, status: 'current' as const }
    }
    return { player, index, status: 'remaining' as const }
  })

  const phaseLabels = [...new Set(players.map(entry => getPlayerPhaseLabel(entry.player)))]
  return {
    label,
    phaseLabel: phaseLabels.join(' · '),
    phaseLabels,
    totalCount: players.length,
    remainingCount: players.filter(entry => entry.status === 'remaining').length,
    soldCount: players.filter(entry => entry.status === 'sold').length,
    unsoldCount: players.filter(entry => entry.status === 'unsold').length,
    currentPlayer:
      s.phase === 'live' || s.phase === 'paused' ? (s.players[s.lotIndex] ?? null) : null,
    players,
  }
}

const clampClockSeconds = (value: number | undefined, fallback: number) =>
  Number.isFinite(value) ? Math.max(3, Math.min(60, Math.round(value as number))) : fallback

function normalizedClockSettings(settings: ClockSettings): ClockSettings {
  const preset = CLOCK_PRESETS[settings.preset] ?? CLOCK_PRESETS.standard
  const presetName = settings.preset in CLOCK_PRESETS ? settings.preset : 'standard'
  return {
    preset: presetName,
    openSeconds: clampClockSeconds(settings.openSeconds, preset.openSeconds),
    bidSeconds: clampClockSeconds(settings.bidSeconds, preset.bidSeconds),
  }
}

function clockLimitFor(settings: ClockSettings, inBidding: boolean, secondChanceStarted: boolean): number {
  const base = inBidding ? settings.bidSeconds : settings.openSeconds
  return Math.max(1, secondChanceStarted ? Math.ceil(base / 2) : base)
}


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
    // The rolling feed stays at 200 entries, even for same-millisecond events.
    id: `msg-${now}-${Number(messages[messages.length - 1]?.id.split('-').pop() ?? 0) + 1}`,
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
      : allocateMiniSets(getModePlayers(mode, retainedPriceSettings))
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
    lotId: 0,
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
              remaining: Math.max(0, roundMoney(team.remaining - finalPrice)),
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
    lotId: s.lotId + 1,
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

function introduceSet(state: RoomState, player: Player, now: number, opening = false): RoomState {
  const code = getPlayerSetLabel(player)
  return {
    ...state,
    introduction: { code, startedAt: now, endsAt: now + SET_INTRO_DURATION_MS, opening },
  }
}

function beginLot(state: RoomState, player: Player, now: number): RoomState {
  const previous = state.players[state.lotIndex - 1]
  if (previous && getPlayerSetLabel(previous) === getPlayerSetLabel(player)) {
    return { ...state, messages: lotOpenMessage(state, player, now) }
  }
  return introduceSet(state, player, now)
}

function resetToLobby(s: RoomState, mode: AuctionMode, now: number, systemText?: string): RoomState {
  const selectedPool =
    mode === 'scratch'
      ? scratchPlayerPool(s.retainedPriceSettings, s.purseSettings.auctionLength ?? 'full')
      : allocateMiniSets(getModePlayers(mode, s.retainedPriceSettings))
  const ordered = orderPool(selectedPool, ((Math.floor(now / 1000) ^ DEFAULT_SEED) >>> 0) || DEFAULT_SEED)
  const messages = systemText
    ? appendMessage(s.messages, { type: 'system', text: systemText }, now)
    : s.messages

  return {
    ...s,
    mode,
    introduction: undefined,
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

// Passing is per franchise for the current lot. A team may decline even
// when it cannot afford the next bid. Settlement still checks bid eligibility.
export function canTeamPass(s: RoomState, teamId: string | null) {
  return Boolean(teamId && s.phase === 'live' && !s.introduction && currentPlayer(s) &&
    s.leaderId !== teamId && !s.passedTeamIds.includes(teamId) &&
    s.participants.some(p => p.teamId === teamId) && s.teams.some(team => team.id === teamId))
}

export function reducer(s: RoomState, action: Action): RoomState {
  const now = 'now' in action ? action.now ?? Date.now() : Date.now()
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

    case 'SET_PARTICIPANT_NAME': {
      const cleanName = action.name.trim().slice(0, 24)
      if (!cleanName) return s
      return {
        ...s,
        participants: s.participants.map(p =>
          p.id === action.participantId ? { ...p, name: cleanName } : p,
        ),
      }
    }

    case 'SELECT_TEAM': {
      if (s.phase === 'complete') return s
      const participant = s.participants.find(p => p.id === action.participantId)
      if (!participant) return s
      const teamInPlay = participant.teamId
      const isLeadingCurrentLot =
        teamInPlay !== null &&
        (s.phase === 'live' || s.phase === 'paused') &&
        s.leaderId === teamInPlay
      if (action.teamId === null) {
        if (!participant.teamId || isLeadingCurrentLot) return s
        return {
          ...s,
          participants: s.participants.map(p => (p.id === action.participantId ? { ...p, teamId: null } : p)),
        }
      }
      if (isLeadingCurrentLot) return s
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
      if (action.actorId !== s.hostId || action.mode === s.mode) return s
      return resetToLobby(
        s,
        action.mode,
        now,
        `Host switched mode to ${action.mode === 'mini-2027' ? 'Mini Auction 2027' : 'Start From Scratch'}`,
      )
    }

    case 'CONFIGURE_PURSE': {
      if (action.actorId !== s.hostId || s.mode !== 'scratch') return s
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
      const isLobby = s.phase === 'lobby'
      const teams = s.teams.map(team => {
        const purse = settings.mode === 'common' ? settings.commonPurse : settings.teamPurses[team.id]
        if (isLobby) return { ...team, purse, remaining: purse }
        // Mid-auction: money already spent stays spent; only the unspent balance moves.
        const spent = roundMoney(team.purse - team.remaining)
        return { ...team, purse, remaining: roundMoney(Math.max(0, purse - spent)) }
      })
      const lengthChanged = settings.auctionLength !== s.purseSettings.auctionLength
      let players = s.players
      let seed = s.seed
      if (lengthChanged && isLobby) {
        const pool = orderPool(scratchPlayerPool(s.retainedPriceSettings, settings.auctionLength), DEFAULT_SEED)
        players = pool.items
        seed = pool.seed
      } else if (lengthChanged) {
        // Mid-auction: keep every lot that has started (and the current lot) intact;
        // rebuild only the lots that have not started yet.
        const preservedCount =
          s.phase === 'live' || s.phase === 'paused' ? s.lotIndex + 1 : s.lotIndex
        const preserved = s.players.slice(0, preservedCount)
        const existingFuture = s.players.slice(preservedCount)
        const fresh = orderPool(scratchPlayerPool(s.retainedPriceSettings, settings.auctionLength), DEFAULT_SEED)
        const maxFuture = Math.max(0, fresh.items.length - preserved.length)
        let future: Player[]
        if (existingFuture.length >= maxFuture) {
          future = existingFuture.slice(0, maxFuture)
        } else {
          const seen = new Set([
            ...preserved.map(player => player.id),
            ...existingFuture.map(player => player.id),
            ...s.results.map(result => result.player.id),
            ...s.unsoldPlayers.map(player => player.id),
          ])
          const setOrder = new Map([...new Set(scratchPlayerPool(s.retainedPriceSettings, 'full')
            .map(getPlayerSetLabel))].map((label, index) => [label, index]))
          const setPosition = (player: Player) => setOrder.get(getPlayerSetLabel(player)) ?? Infinity
          const lastStarted = preserved[preserved.length - 1]
          const earliest = lastStarted ? setPosition(lastStarted) : 0
          const additions = fresh.items
            .filter(player => !seen.has(player.id) && setPosition(player) >= earliest)
            .slice(0, maxFuture - existingFuture.length)
          future = [...existingFuture, ...additions].sort((a, b) => setPosition(a) - setPosition(b))
        }
        players = [...preserved, ...future]
        seed = fresh.seed
      }
      return {
        ...s,
        purseSettings: settings,
        teams,
        players,
        seed,
        ...(isLobby && lengthChanged ? { lotIndex: 0 } : {}),
        ...(isLobby
          ? {}
          : {
              messages: appendMessage(
                s.messages,
                {
                  type: 'system',
                  text: `Host updated purses${lengthChanged ? ` and pool size (${players.length} lots)` : ''}`,
                },
                now,
              ),
            }),
      }
    }

    case 'CONFIGURE_RETAINED_PRICES': {
      if (action.actorId !== s.hostId || s.mode !== 'scratch') return s
      const clampPrice = (price: number) =>
        Number.isFinite(price)
          ? roundMoney(Math.max(RETAINED_PRICE_FLOOR, Math.min(2, price)))
          : DEFAULT_RETAINED_PRICE_SETTINGS.defaultPrice
      const settings: RetainedPriceSettings = {
        mode: action.settings.mode === 'manual' ? 'manual' : 'default',
        defaultPrice: clampPrice(action.settings.defaultPrice),
        prices: Object.fromEntries(Object.entries(action.settings.prices).map(([id, price]) => [id, clampPrice(price)])),
      }
      if (s.phase === 'lobby') {
        return {
          ...s,
          retainedPriceSettings: settings,
          players: orderPool(scratchPlayerPool(settings, s.purseSettings.auctionLength), s.seed).items,
          lotIndex: 0,
          currentBid: 0,
          leaderId: null,
        }
      }
      // Mid-auction: re-price only retained lots that have not started yet
      // (plus unsold retained players waiting for the accelerated round).
      // The current lot and every completed lot keep their base prices.
      const retainedPrices = new Map(
        getModePlayers('scratch', settings)
          .filter(player => player.basePriceSource === 'custom-retained-start')
          .map(player => [player.id, player.basePrice]),
      )
      const start = upcomingStartIndex(s)
      const withPrice = (player: Player) =>
        retainedPrices.has(player.id) ? { ...player, basePrice: retainedPrices.get(player.id)! } : player
      return {
        ...s,
        retainedPriceSettings: settings,
        players: s.players.map((player, index) => (index >= start ? withPrice(player) : player)),
        unsoldPlayers: s.unsoldPlayers.map(withPrice),
        messages: appendMessage(
          s.messages,
          { type: 'system', text: 'Host updated retained starting prices for upcoming lots' },
          now,
        ),
      }
    }

    case 'CONFIGURE_CLOCK': {
      if (action.actorId !== s.hostId) return s
      const clockSettings = normalizedClockSettings(action.settings)
      const inBidding = s.currentBid > 0 || s.leaderId !== null
      const newMax = clockLimitFor(clockSettings, inBidding, s.secondChanceStarted)
      const oldMax = s.maxSeconds > 0 ? s.maxSeconds : clockLimitFor(s.clockSettings, inBidding, s.secondChanceStarted)
      const isRunningLot = s.phase === 'live' || s.phase === 'paused'
      // Mid-lot changes shift the live countdown by the same delta (never below 1s),
      // so lengthening the clock grants time and shortening it trims time.
      const seconds = isRunningLot
        ? Math.max(1, Math.min(newMax, s.seconds + (newMax - oldMax)))
        : newMax
      return {
        ...s,
        clockSettings,
        seconds,
        maxSeconds: newMax,
        messages: appendMessage(
          s.messages,
          {
            type: 'system',
            text: `Host changed the bidding clock to ${clockSettings.openSeconds}s open · ${clockSettings.bidSeconds}s per bid`,
          },
          now,
        ),
      }
    }

    case 'START': {
      if (action.actorId !== s.hostId || s.phase !== 'lobby') return s
      if (!getParticipant(s, s.hostId)?.teamId || getClaimedTeamIds(s).size === 0) return s
      // Opening lot is drawn randomly from the first set, during the auction.
      const drawn = drawFromCurrentSet(s.players, 0, s.seed)
      const firstPlayer = drawn.players[0]
      const openSecs = lotSeconds(s)
      const withAnnouncement: RoomState = {
        ...s,
        lotId: s.lotId + 1,
        players: drawn.players,
        seed: drawn.seed,
        phase: 'live',
        seconds: openSecs,
        maxSeconds: openSecs,
        passedTeamIds: [],
        announcement: { text: 'The auction is live. Let the bidding begin.', type: 'info' },
        messages: appendMessage(s.messages, { type: 'system', text: 'Host started the auction!' }, now),
      }
      return firstPlayer
        ? introduceSet(withAnnouncement, firstPlayer, now, true)
        : withAnnouncement
    }

    case 'TOGGLE_PAUSE': {
      if (action.actorId !== s.hostId) return s
      if (s.phase === 'live') {
        return {
          ...s,
          phase: 'paused',
          introduction: s.introduction ? { ...s.introduction, pausedAt: now } : undefined,
          messages: appendMessage(s.messages, { type: 'system', text: 'Host paused the auction' }, now),
        }
      }
      if (s.phase === 'paused') {
        const intro = s.introduction
        const delay = intro?.pausedAt === undefined ? 0 : Math.max(0, now - intro.pausedAt)
        return {
          ...s,
          phase: 'live',
          introduction: intro ? { ...intro, startedAt: intro.startedAt + delay, endsAt: intro.endsAt + delay, pausedAt: undefined } : undefined,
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
          const drawnSecondChance = drawFromCurrentSet(nextState.players, nextState.lotIndex, nextState.seed)
          const drawnSecondChanceState: RoomState = {
            ...nextState,
            players: drawnSecondChance.players,
            seed: drawnSecondChance.seed,
          }
          const nextPlayer = drawnSecondChanceState.players[drawnSecondChanceState.lotIndex]
          return nextPlayer
            ? beginLot(drawnSecondChanceState, nextPlayer, now)
            : drawnSecondChanceState
        }
        return {
          ...s,
          phase: 'complete',
          announcement: null,
          messages: appendMessage(s.messages, { type: 'system', text: 'Auction complete!' }, now),
        }
      }
      const openSecs = lotSeconds(s)
      // This lot is drawn randomly from the remaining players of its set.
      const drawn = drawFromCurrentSet(s.players, s.lotIndex, s.seed)
      const nextPlayer = drawn.players[s.lotIndex]
      const nextState: RoomState = {
        ...s,
        players: drawn.players,
        seed: drawn.seed,
        phase: 'live',
        announcement: null,
        passedTeamIds: [],
        seconds: openSecs,
        maxSeconds: openSecs,
      }
      return nextPlayer ? beginLot(nextState, nextPlayer, now) : nextState
    }

    case 'BID': {
      if (s.phase !== 'live' || s.introduction) return s
      const participant = s.participants.find(p => p.id === action.actorId)
      if (!participant?.teamId) return s
      return placeBid(s, participant.teamId, now)
    }

    case 'PASS': {
      const participant = getParticipant(s, action.actorId)
      const player = currentPlayer(s)
      if (!participant?.teamId || !canTeamPass(s, participant.teamId)) return s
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

    case 'FINISH_INTRODUCTION': {
      if (s.phase !== 'live' || !s.introduction || now < s.introduction.endsAt) return s
      const player = currentPlayer(s)
      const live = { ...s, introduction: undefined }
      return player ? { ...live, messages: lotOpenMessage(live, player, now) } : live
    }

    case 'TICK': {
      if (s.phase !== 'live' || s.introduction) return s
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
  if (s.introduction) return { allowed: false, reason: 'Set introduction in progress' }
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

  return {
    teams: teamReports,
    totalSpend: roundMoney(teamReports.reduce((sum, report) => sum + report.spend, 0)),
    highestSale,
    soldCount: s.results.filter(result => result.soldTo).length,
    unsoldCount: s.results.filter(result => !result.soldTo).length,
    incompleteSquads: teamReports.filter(report => !report.squadComplete).length,
  }
}
