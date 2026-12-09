import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { CLOCK_PRESETS, DEFAULT_PURSE_SETTINGS, RULES } from '../src/data/teams.ts'
import { players } from '../src/data/players.ts'
import {
  DEFAULT_RETAINED_PRICE_SETTINGS,
  getModePlayers,
  IPL_2027,
  IPL_2027_AUCTION_PLAYERS,
  MINIMUM_SCRATCH_PURSE,
  RETAINED_PRICE_FLOOR,
} from '../src/data/ipl2027.ts'
import {
  canTeamBid,
  createInitialRoomState,
  getAuctionAnalytics,
  reducer,
} from '../src/domain/auction.ts'
import type { Player, PurseSettings, RoomState } from '../src/domain/types.ts'

function twoPlayerLiveState(player: Player, cskPurse = 60, miPurse = 60): RoomState {
  let state = createInitialRoomState({ roomCode: 'TEST01', hostId: 'host-1', hostName: 'Host', seed: 1234 })
  state = reducer(state, { type: 'JOIN_PARTICIPANT', participantId: 'guest-1', name: 'Friend' })
  state = reducer(state, { type: 'SELECT_TEAM', participantId: 'host-1', teamId: 'csk' })
  state = reducer(state, { type: 'SELECT_TEAM', participantId: 'guest-1', teamId: 'mi' })
  state = reducer(state, { type: 'START', actorId: 'host-1' })
  return {
    ...state,
    phase: 'live',
    players: [player],
    lotIndex: 0,
    teams: state.teams.map(team => {
      const purse = team.id === 'csk' ? cskPurse : team.id === 'mi' ? miPurse : 60
      return { ...team, purse, remaining: purse }
    }),
  }
}

describe('multiplayer auction purse & host-only configuration', () => {
  it('exposes IPL-sized squad and overseas limits', () => {
    expect(RULES.minSquad).toBe(18)
    expect(RULES.maxSquad).toBe(25)
    expect(RULES.maxOverseas).toBe(8)
  })

<<<<<<< HEAD
  it('applies shared and individual purses to the real team roster', () => {
    const state = initialState()
    const common = reducer(state, { type:'CONFIGURE_PURSE', settings:{ ...DEFAULT_PURSE_SETTINGS, commonPurse:100 } })
    expect(common.teams.every(team => team.purse === 100 && team.remaining === 100)).toBe(true)
    const individualMode: PurseSettings = { ...common.purseSettings, mode:'individual' }
    const individual = reducer(common, { type:'CONFIGURE_PURSE', settings:individualMode })
    expect(individual.teams.every(team => team.purse === 100)).toBe(true)
    const tailored = reducer(individual, { type:'CONFIGURE_PURSE', settings:{ ...individual.purseSettings, teamPurses:{ ...individual.purseSettings.teamPurses, csk:110, mi:105 } } })
    expect(tailored.teams.find(team => team.id === 'csk')?.purse).toBe(110)
    expect(tailored.teams.find(team => team.id === 'mi')?.purse).toBe(105)
    expect(tailored.teams.find(team => team.id === 'rcb')?.purse).toBe(100)
    const floorApplied = reducer(tailored, { type:'CONFIGURE_PURSE', settings:{ ...tailored.purseSettings, commonPurse:1, teamPurses:{ ...tailored.purseSettings.teamPurses, csk:1 } } })
=======
  it('allows only the host to configure purses and clock', () => {
    let state = createInitialRoomState({ roomCode: 'ROOM11', hostId: 'host-1', hostName: 'Host' })
    state = reducer(state, { type: 'JOIN_PARTICIPANT', participantId: 'guest-1', name: 'Guest' })

    // Guest attempt is ignored
    const guestAttempt = reducer(state, {
      type: 'CONFIGURE_PURSE',
      actorId: 'guest-1',
      settings: { ...DEFAULT_PURSE_SETTINGS, commonPurse: 150 },
    })
    expect(guestAttempt.teams.every(team => team.purse === 120)).toBe(true)

    const guestClockAttempt = reducer(state, {
      type: 'CONFIGURE_CLOCK',
      actorId: 'guest-1',
      settings: CLOCK_PRESETS.fast,
    })
    expect(guestClockAttempt.clockSettings.preset).toBe('standard')

    // Host configures common and individual purses
    const common = reducer(state, {
      type: 'CONFIGURE_PURSE',
      actorId: 'host-1',
      settings: { ...DEFAULT_PURSE_SETTINGS, commonPurse: 140 },
    })
    expect(common.teams.every(team => team.purse === 140 && team.remaining === 140)).toBe(true)

    const individualMode: PurseSettings = { ...common.purseSettings, mode: 'individual' }
    const individual = reducer(common, { type: 'CONFIGURE_PURSE', actorId: 'host-1', settings: individualMode })
    const tailored = reducer(individual, {
      type: 'CONFIGURE_PURSE',
      actorId: 'host-1',
      settings: {
        ...individual.purseSettings,
        teamPurses: { ...individual.purseSettings.teamPurses, csk: 160, mi: 110 },
      },
    })
    expect(tailored.teams.find(team => team.id === 'csk')?.purse).toBe(160)
    expect(tailored.teams.find(team => team.id === 'mi')?.purse).toBe(110)

    const floorApplied = reducer(tailored, {
      type: 'CONFIGURE_PURSE',
      actorId: 'host-1',
      settings: {
        ...tailored.purseSettings,
        commonPurse: 1,
        teamPurses: { ...tailored.purseSettings.teamPurses, csk: 1 },
      },
    })
>>>>>>> recovery-multiplayer
    expect(floorApplied.teams.every(team => team.purse >= MINIMUM_SCRATCH_PURSE)).toBe(true)

    const fastClock = reducer(floorApplied, {
      type: 'CONFIGURE_CLOCK',
      actorId: 'host-1',
      settings: CLOCK_PRESETS.fast,
    })
    expect(fastClock.clockSettings.openSeconds).toBe(8)
    expect(fastClock.clockSettings.bidSeconds).toBe(6)
  })

<<<<<<< HEAD
  it('preserves selected franchise and purse settings after reset', () => {
    let state = initialState()
    state = reducer(state, { type:'SELECT_TEAM', teamId:'mi' })
    state = reducer(state, { type:'CONFIGURE_PURSE', settings:{ ...DEFAULT_PURSE_SETTINGS, commonPurse:100 } })
    state = reducer(state, { type:'START' })
    state = reducer(state, { type:'RESET' })
    expect(state.phase).toBe('lobby')
    expect(state.teams.find(team => team.isUser)?.id).toBe('mi')
    expect(state.teams.every(team => team.purse === 100)).toBe(true)
=======
  it('prevents two participants from claiming the same franchise and preserves claims on reset', () => {
    let state = createInitialRoomState({ roomCode: 'ROOM22', hostId: 'host-1', hostName: 'Host' })
    state = reducer(state, { type: 'JOIN_PARTICIPANT', participantId: 'guest-1', name: 'Guest' })
    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'host-1', teamId: 'mi' })
    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'guest-1', teamId: 'mi' })

    expect(state.participants.find(p => p.id === 'host-1')?.teamId).toBe('mi')
    expect(state.participants.find(p => p.id === 'guest-1')?.teamId).toBeNull()

    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'guest-1', teamId: 'csk' })
    state = reducer(state, { type: 'START', actorId: 'host-1' })
    expect(state.phase).toBe('live')

    // Guest cannot reset
    expect(reducer(state, { type: 'RESET', actorId: 'guest-1' }).phase).toBe('live')

    // Host resets back to lobby while keeping participants and claimed teams
    const reset = reducer(state, { type: 'RESET', actorId: 'host-1' })
    expect(reset.phase).toBe('lobby')
    expect(reset.participants.find(p => p.id === 'host-1')?.teamId).toBe('mi')
    expect(reset.participants.find(p => p.id === 'guest-1')?.teamId).toBe('csk')
>>>>>>> recovery-multiplayer
  })

  it('reserves enough purse to keep a roster able to reach its minimum', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
<<<<<<< HEAD
    const state = liveState(player, 7.09)
    expect(canUserBid(state)).toBe(false)
    const exactReserve = liveState(player, 7.1)
    expect(canUserBid(exactReserve)).toBe(true)
    let afterPurchase = reducer(exactReserve, { type:'BID', teamId:'csk' })
    for (let tick = 0; tick < RULES.bidSeconds; tick += 1) afterPurchase = reducer(afterPurchase, { type:'TICK' })
    const user = afterPurchase.teams.find(team => team.id === 'csk')!
    expect(user.remaining).toBeGreaterThanOrEqual(Math.round((user.minSquad - user.players.length) * RULES.minPrice * 100) / 100)
=======
    const state = twoPlayerLiveState(player, 5.39)
    expect(canTeamBid(state, 'csk')).toBe(false)

    const exactReserve = twoPlayerLiveState(player, 5.4)
    expect(canTeamBid(exactReserve, 'csk')).toBe(true)

    let afterPurchase = reducer(exactReserve, { type: 'BID', actorId: 'host-1' })
    for (let tick = 0; tick < RULES.bidSeconds; tick += 1) {
      afterPurchase = reducer(afterPurchase, { type: 'TICK' })
    }
    const csk = afterPurchase.teams.find(team => team.id === 'csk')!
    expect(csk.remaining).toBeGreaterThanOrEqual(
      Math.round((csk.minSquad - csk.players.length) * RULES.minPrice * 100) / 100,
    )
>>>>>>> recovery-multiplayer
  })

  it('enforces overseas and maximum squad slots', () => {
    const overseasPlayer = players.find(candidate => candidate.category.endsWith('Overseas'))!
    const state = twoPlayerLiveState(overseasPlayer)
    const csk = state.teams.find(team => team.id === 'csk')!
    const fullOverseas = {
      ...csk,
      players: Array.from({ length: 8 }, (_, index) => ({ ...overseasPlayer, id: `owned-${index}` })),
    }
    const fullRoster = {
      ...csk,
      players: Array.from({ length: 25 }, (_, index) => ({ ...players[0], id: `owned-${index}` })),
    }
    expect(
      canTeamBid({ ...state, teams: state.teams.map(team => (team.id === 'csk' ? fullOverseas : team)) }, 'csk'),
    ).toBe(false)
    expect(
      canTeamBid({ ...state, teams: state.teams.map(team => (team.id === 'csk' ? fullRoster : team)) }, 'csk'),
    ).toBe(false)
  })
})

describe('auction mode selection and official 2027 pools', () => {
  it('loads 282 auction-listed players and retains 184 players in mini mode', () => {
    const initial = createInitialRoomState({ roomCode: 'MINI01', hostId: 'host-1', hostName: 'Host' })
    const state = reducer(initial, { type: 'SET_MODE', actorId: 'host-1', mode: 'mini-2027' })
    expect(state.mode).toBe('mini-2027')
    expect(state.players).toHaveLength(282)
    expect(new Set(state.players.map(player => player.id)).size).toBe(282)
    const listedIds = new Set(state.players.map(player => player.id))
    expect(state.teams.reduce((sum, team) => sum + team.players.length, 0)).toBe(184)
    for (const franchise of IPL_2027.franchises) {
      const team = state.teams.find(candidate => candidate.id === franchise.id)!
      expect(team.players.map(player => player.id).sort()).toEqual(
        franchise.retainedPlayers.map(player => player.id).sort(),
      )
      expect(team.purse).toBe(franchise.purse)
      expect(team.players.every(player => !listedIds.has(player.id))).toBe(true)
    }
  })

  it('loads all 466 unique players into scratch mode with ten empty squads', () => {
    const state = createInitialRoomState({ roomCode: 'SCR001', hostId: 'host-1', hostName: 'Host' })
    expect(state.mode).toBe('scratch')
    expect(state.players).toHaveLength(466)
    expect(new Set(state.players.map(player => player.id)).size).toBe(466)
    expect(state.teams).toHaveLength(10)
    expect(state.teams.every(team => team.players.length === 0)).toBe(true)
    expect(state.teams.every(team => team.purse >= MINIMUM_SCRATCH_PURSE)).toBe(true)
  })

  it('prices every retained player at or above 0.75 Cr and keeps retention salary separate', () => {
    const scratchRetained = getModePlayers('scratch', DEFAULT_RETAINED_PRICE_SETTINGS).filter(
      player => player.basePriceSource === 'custom-retained-start',
    )
    expect(scratchRetained).toHaveLength(184)
    expect(scratchRetained.every(player => player.basePrice >= RETAINED_PRICE_FLOOR)).toBe(true)
    expect(
      scratchRetained.every(
        player =>
          player.officialRetentionSalary !== undefined &&
          player.estimatedBasePrice !== undefined &&
          player.estimatedMarketValue !== undefined &&
          Boolean(player.valuationReason),
      ),
    ).toBe(true)
  })

  it('preserves all official auction base prices while applying manual prices only to retained players', () => {
    const state = createInitialRoomState({ roomCode: 'RET001', hostId: 'host-1', hostName: 'Host' })
    const retainedRecord = IPL_2027.retainedPlayers[0]!
    const settings = {
      ...state.retainedPriceSettings,
      mode: 'manual' as const,
      prices: { [retainedRecord.id]: 1.35 },
    }
    const configured = reducer(state, { type: 'CONFIGURE_RETAINED_PRICES', actorId: 'host-1', settings })
    const listed = configured.players.filter(player => player.basePriceSource === 'official-auction-list')
    expect(listed).toHaveLength(282)
    const officialPrices = new Map(IPL_2027_AUCTION_PLAYERS.map(player => [player.id, player.basePrice]))
    expect(listed.every(player => officialPrices.get(player.id) === player.basePrice)).toBe(true)
    const retained = configured.players.find(player => player.id === retainedRecord.id)!
    expect(retained.basePrice).toBe(1.35)
    expect(retained.basePriceSource).toBe('custom-retained-start')
  })
})

describe('multiplayer bidding, smart pass resolution, and analytics', () => {
  it('settles immediately when all remaining eligible teams pass', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
    let state = twoPlayerLiveState(player)
    state = reducer(state, { type: 'BID', actorId: 'host-1' })
    expect(state.leaderId).toBe('csk')
    expect(state.currentBid).toBe(2)

    // Guest passes; since no other claimed team can bid, lot settles immediately as SOLD
    state = reducer(state, { type: 'PASS', actorId: 'guest-1' })
    expect(state.phase).toBe('result')
    expect(state.results.at(-1)?.soldTo).toBe('csk')
    expect(state.results.at(-1)?.price).toBe(2)
    expect(state.teams.find(t => t.id === 'csk')?.remaining).toBe(58)
  })

  it('records UNSOLD results and returns each unsold player only once', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
    let state = { ...twoPlayerLiveState(player), seconds: 1 }
    state = reducer(state, { type: 'TICK' })
    expect(state.results.at(-1)?.soldTo).toBeNull()
    expect(state.unsoldPlayers).toHaveLength(1)

    state = reducer(state, { type: 'NEXT_LOT' })
    expect(state.secondChanceStarted).toBe(true)
    expect(state.players.at(-1)?.id).toBe(player.id)

    state = reducer({ ...state, seconds: 1, leaderId: null, currentBid: 0 }, { type: 'TICK' })
    expect(state.unsoldPlayers).toHaveLength(0)
    state = reducer(state, { type: 'NEXT_LOT' })
    expect(state.phase).toBe('complete')
    expect(state.results).toHaveLength(2)
  })

  it('summarizes analytics scoped to claimed multiplayer franchises', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
    const state = twoPlayerLiveState(player)
    const acquired = { ...players[0], purchasePrice: 10 }
    const report = getAuctionAnalytics({
      ...state,
      teams: state.teams.map(candidate =>
        candidate.id === 'csk' ? { ...candidate, players: [acquired], remaining: 50 } : candidate,
      ),
      results: [{ player: acquired, soldTo: 'csk', price: 10 }],
    })
    expect(report.teams).toHaveLength(2)
    expect(report.soldCount).toBe(1)
    expect(report.highestSale?.price).toBe(10)
    expect(report.totalSpend).toBe(10)
    expect(report.incompleteSquads).toBe(2)
  })
})

<<<<<<< HEAD
describe('result animation requirements', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8')
=======
describe('Phase 1 guardrails (no player images, no AI bidders)', () => {
  const auctionRoom = readFileSync(fileURLToPath(new URL('../src/components/AuctionRoom.tsx', import.meta.url)), 'utf8')
  const badges = readFileSync(fileURLToPath(new URL('../src/components/Badges.tsx', import.meta.url)), 'utf8')
>>>>>>> recovery-multiplayer
  const app = readFileSync(fileURLToPath(new URL('../src/App.tsx', import.meta.url)), 'utf8')
  const engine = readFileSync(fileURLToPath(new URL('../src/domain/auction.ts', import.meta.url)), 'utf8')

<<<<<<< HEAD
  it('keeps reduced-motion support and polite live auction updates', () => {
    expect(css).toContain('prefers-reduced-motion:reduce')
    expect(app).toContain('aria-live="polite"')
=======
  it('excludes player photos and AI bidder logic in Phase 1', () => {
    expect(badges).not.toContain('<img')
    expect(auctionRoom).not.toContain('<img')
    expect(app).not.toContain('PHOTO CREDITS')
    expect(engine).not.toContain('AI_TURN')
    expect(engine).not.toContain('prepareAI')
>>>>>>> recovery-multiplayer
  })
})
