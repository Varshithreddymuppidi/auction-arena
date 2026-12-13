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
  canTeamPass,
  createInitialRoomState,
  getAuctionAnalytics,
  getAuctionSets,
  getCurrentPlayer,
  getCurrentSetInfo,
  getNextSetPlayers,
  getPlayerPhaseLabel,
  getPlayerSetLabel,
  getUpcomingPlayers,
  reducer,
} from '../src/domain/auction.ts'
import type { Player, PurseSettings, RoomState } from '../src/domain/types.ts'

function finishIntroduction(state: RoomState): RoomState {
  return reducer(state, { type: 'FINISH_INTRODUCTION', now: state.introduction?.endsAt })
}

function twoPlayerLiveState(player: Player, cskPurse = 60, miPurse = 60): RoomState {
  let state = createInitialRoomState({ roomCode: 'TEST01', hostId: 'host-1', hostName: 'Host', seed: 1234 })
  state = reducer(state, { type: 'JOIN_PARTICIPANT', participantId: 'guest-1', name: 'Friend' })
  state = reducer(state, { type: 'SELECT_TEAM', participantId: 'host-1', teamId: 'csk' })
  state = reducer(state, { type: 'SELECT_TEAM', participantId: 'guest-1', teamId: 'mi' })
  state = reducer(state, { type: 'START', actorId: 'host-1' })
  return {
    ...state,
    phase: 'live',
    introduction: undefined,
    players: [player],
    lotIndex: 0,
    teams: state.teams.map(team => {
      const purse = team.id === 'csk' ? cskPurse : team.id === 'mi' ? miPurse : 60
      return { ...team, purse, remaining: purse }
    }),
  }
}

describe('multiplayer auction purse & host-only configuration', () => {
  it('keeps passes franchise-local and clears them for a second-chance lot', () => {
    const opening = twoPlayerLiveState(IPL_2027_AUCTION_PLAYERS[0])
    const passed = reducer(opening, { type: 'PASS', actorId: 'host-1' })
    expect(passed.passedTeamIds).toEqual(['csk'])
    expect(canTeamPass(passed, 'mi')).toBe(true)
    expect(canTeamPass(passed, 'csk')).toBe(false)
    expect(canTeamPass(passed, 'rcb')).toBe(false)
    expect(reducer(passed, { type: 'PASS', actorId: 'host-1' })).toBe(passed)
    const settled = reducer(passed, { type: 'PASS', actorId: 'guest-1' })
    expect(settled.phase).toBe('result')
    expect(settled.results[0].soldTo).toBeNull()
    const next = finishIntroduction(reducer(settled, { type: 'NEXT_LOT' }))
    expect(next.secondChanceStarted).toBe(true)
    expect(next.passedTeamIds).toEqual([])
    expect(canTeamPass(next, 'csk')).toBe(true)
    expect(canTeamPass(next, 'mi')).toBe(true)
  })

  it('exposes IPL-sized squad and overseas limits', () => {
    expect(RULES.minSquad).toBe(18)
    expect(RULES.maxSquad).toBe(25)
    expect(RULES.maxOverseas).toBe(8)
  })

  it('requires the host to claim a franchise before starting', () => {
    let state = createInitialRoomState({ roomCode: 'HOST01', hostId: 'host-1', hostName: 'Host' })
    state = reducer(state, { type: 'JOIN_PARTICIPANT', participantId: 'guest-1', name: 'Guest' })
    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'guest-1', teamId: 'mi' })

    const guestTeamCannotStart = reducer(state, { type: 'START', actorId: 'host-1' })
    expect(guestTeamCannotStart.phase).toBe('lobby')

    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'host-1', teamId: 'csk' })
    expect(reducer(state, { type: 'START', actorId: 'host-1' }).phase).toBe('live')
  })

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
    expect(floorApplied.teams.every(team => team.purse >= MINIMUM_SCRATCH_PURSE)).toBe(true)

    const fastClock = reducer(floorApplied, {
      type: 'CONFIGURE_CLOCK',
      actorId: 'host-1',
      settings: CLOCK_PRESETS.fast,
    })
    expect(fastClock.clockSettings.openSeconds).toBe(8)
    expect(fastClock.clockSettings.bidSeconds).toBe(6)
  })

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
  })

  it('reserves enough purse to keep a roster able to reach its minimum', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
    const state = twoPlayerLiveState(player, 7.09)
    expect(canTeamBid(state, 'csk')).toBe(false)

    const exactReserve = twoPlayerLiveState(player, 7.1)
    expect(canTeamBid(exactReserve, 'csk')).toBe(true)

    let afterPurchase = reducer(exactReserve, { type: 'BID', actorId: 'host-1' })
    for (let tick = 0; tick < RULES.bidSeconds; tick += 1) {
      afterPurchase = reducer(afterPurchase, { type: 'TICK' })
    }
    const csk = afterPurchase.teams.find(team => team.id === 'csk')!
    expect(csk.remaining).toBeGreaterThanOrEqual(
      Math.round((csk.minSquad - csk.players.length) * RULES.minPrice * 100) / 100,
    )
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

describe('live host settings, late claims, and next-set preview', () => {
  it('previews upcoming lots and the next set in order', () => {
    const initial = createInitialRoomState({ roomCode: 'NEXT01', hostId: 'host-1', hostName: 'Host', seed: 1234 })

    expect(getUpcomingPlayers(initial, 3).map(entry => entry.lotNumber)).toEqual([1, 2, 3])

    const firstLabel = getPlayerSetLabel(initial.players[0]!)
    const nextSet = getNextSetPlayers(initial)
    expect(nextSet.label).toBe(firstLabel)
    expect(nextSet.players.every(entry => getPlayerSetLabel(entry.player) === firstLabel)).toBe(true)
    expect(nextSet.remainingCount).toBe(nextSet.players.length)
    expect(nextSet.following?.label).toBe(getPlayerSetLabel(initial.players[nextSet.remainingCount]!))

    // On the last lot of the first set, the next set is the following set.
    const transition = nextSet.remainingCount
    expect(transition).toBeGreaterThan(0)
    const live = { ...initial, phase: 'live' as const, lotIndex: transition - 1 }
    const liveNextSet = getNextSetPlayers(live)
    expect(liveNextSet.label).toBe(nextSet.following?.label)
    expect(liveNextSet.players[0]?.lotNumber).toBe(transition + 1)
  })

  it('runs sets in list order with the next player drawn randomly from the current set', () => {
    // Mini: 282 auction-listed players in 39 official sets.
    const miniInitial = createInitialRoomState({ roomCode: 'SETS01', hostId: 'host-1', hostName: 'Host' })
    const mini = reducer(miniInitial, { type: 'SET_MODE', actorId: 'host-1', mode: 'mini-2027' })
    const miniSets = getAuctionSets(mini)
    expect(mini.players).toHaveLength(282)
    expect(miniSets).toHaveLength(39)
    expect(miniSets.reduce((sum, set) => sum + set.count, 0)).toBe(282)
    expect(new Set(miniSets.map(set => set.label)).size).toBe(39)
    expect(miniSets[0]?.label).toBe('BA1')
    // Sets partition the queue into contiguous blocks, in order.
    expect(miniSets[0]?.startLot).toBe(1)
    expect(miniSets.at(-1)?.endLot).toBe(282)
    for (let i = 1; i < miniSets.length; i += 1) {
      expect(miniSets[i]?.startLot).toBe((miniSets[i - 1]?.endLot ?? 0) + 1)
    }
    for (const set of miniSets) {
      const block = mini.players.slice(set.startLot - 1, set.endLot)
      expect(block.every(player => getPlayerSetLabel(player) === set.label)).toBe(true)
    }
    // The first set contains exactly the official BA1 players (in shuffled order).
    const officialBa1 = IPL_2027_AUCTION_PLAYERS.filter(player => getPlayerSetLabel(player) === 'BA1')
      .map(player => player.id)
      .sort()
    const queuedBa1 = mini.players
      .slice((miniSets[0]?.startLot ?? 1) - 1, miniSets[0]?.endLot)
      .map(player => player.id)
      .sort()
    expect(queuedBa1).toEqual(officialBa1)

    // Scratch starts with the marquee blocks, followed by regular sets.
    const megaSets = getAuctionSets(miniInitial)
    expect(miniInitial.players).toHaveLength(466)
    expect(megaSets.slice(0, 4).map(set => set.label)).toEqual(['MI1', 'MI2', 'MO1', 'MO2'])
    expect(megaSets.reduce((sum, set) => sum + set.count, 0)).toBe(466)
    expect(megaSets.every(set => set.count <= 8)).toBe(true)

    // Once started, the opening lot is drawn from the first set.
    let live = reducer(miniInitial, { type: 'SELECT_TEAM', participantId: 'host-1', teamId: 'csk' })
    live = reducer(live, { type: 'START', actorId: 'host-1' })
    expect(getPlayerSetLabel(getCurrentPlayer(live)!)).toBe('MI1')
    expect(getPlayerPhaseLabel(getCurrentPlayer(live)!)).toBeDefined()
  })

  it('draws each lot at random from the remaining players of the current set during the auction', () => {
    let state = createInitialRoomState({ roomCode: 'DRAW01', hostId: 'host-1', hostName: 'Host', seed: 777, mode: 'mini-2027' })
    state = reducer(state, { type: 'JOIN_PARTICIPANT', participantId: 'guest-1', name: 'Friend' })
    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'host-1', teamId: 'csk' })
    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'guest-1', teamId: 'mi' })

    const ba1Ids = state.players.filter(player => getPlayerSetLabel(player) === 'BA1').map(player => player.id)
    expect(ba1Ids.length).toBeGreaterThan(1)

    state = reducer(state, { type: 'START', actorId: 'host-1' })
    const firstDrawn = getCurrentPlayer(state)!
    expect(ba1Ids).toContain(firstDrawn.id)
    // The draw consumed RNG state but kept the set block intact as a permutation.
    expect(state.seed).not.toBe(777)
    expect(state.players.filter(player => getPlayerSetLabel(player) === 'BA1').map(player => player.id).sort()).toEqual(
      [...ba1Ids].sort(),
    )

    state = finishIntroduction(state)
    // Settle the first lot unsold, then advance: the next lot is drawn at
    // advance time from the players still remaining in BA1.
    state = reducer({ ...state, seconds: 1 }, { type: 'TICK' })
    expect(state.phase).toBe('result')
    state = reducer(state, { type: 'NEXT_LOT' })
    expect(state.phase).toBe('live')
    const secondDrawn = getCurrentPlayer(state)!
    expect(getPlayerSetLabel(secondDrawn)).toBe('BA1')
    expect(secondDrawn.id).not.toBe(firstDrawn.id)
    expect(state.players.filter(player => getPlayerSetLabel(player) === 'BA1').map(player => player.id).sort()).toEqual(
      [...ba1Ids].sort(),
    )
  })

  it('exposes the full current-set roster with sold/unsold/current/remaining status', () => {
    let state = createInitialRoomState({ roomCode: 'DRAW02', hostId: 'host-1', hostName: 'Host', seed: 777 })
    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'host-1', teamId: 'csk' })
    state = reducer(state, { type: 'START', actorId: 'host-1' })

    state = finishIntroduction(state)
    const before = getCurrentSetInfo(state)
    expect(before.label).toBe('MI1')
    expect(before.currentPlayer?.id).toBe(getCurrentPlayer(state)!.id)
    expect(before.players.find(entry => entry.status === 'current')?.player.id).toBe(before.currentPlayer?.id)
    expect(before.remainingCount).toBe(before.totalCount - 1)

    state = reducer({ ...state, seconds: 1 }, { type: 'TICK' })
    const after = getCurrentSetInfo(state)
    expect(after.label).toBe('MI1')
    expect(after.unsoldCount).toBe(1)
    expect(after.players.find(entry => entry.status === 'unsold')?.player.id).toBe(before.currentPlayer?.id)
    expect(after.remainingCount).toBe(after.totalCount - 1)
  })

  it('lets the host change the bidding clock mid-lot, including custom seconds', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
    const state = { ...twoPlayerLiveState(player), seconds: 5 }

    const guestAttempt = reducer(state, { type: 'CONFIGURE_CLOCK', actorId: 'guest-1', settings: CLOCK_PRESETS.relaxed })
    expect(guestAttempt.clockSettings.preset).toBe('standard')

    const relaxed = reducer(state, { type: 'CONFIGURE_CLOCK', actorId: 'host-1', settings: CLOCK_PRESETS.relaxed })
    expect(relaxed.phase).toBe('live')
    expect(relaxed.clockSettings).toEqual({ preset: 'relaxed', openSeconds: 16, bidSeconds: 12 })
    expect(relaxed.maxSeconds).toBe(16)
    expect(relaxed.seconds).toBe(9)

    const afterBid = reducer(relaxed, { type: 'BID', actorId: 'host-1' })
    expect(afterBid.seconds).toBe(12)
    expect(afterBid.maxSeconds).toBe(12)

    const custom = reducer(state, {
      type: 'CONFIGURE_CLOCK',
      actorId: 'host-1',
      settings: { preset: 'standard', openSeconds: 20, bidSeconds: 15 },
    })
    expect(custom.clockSettings.openSeconds).toBe(20)
    expect(custom.clockSettings.bidSeconds).toBe(15)
    expect(custom.seconds).toBe(13)
  })

  it('lets the host update purses mid-auction without refunding money already spent', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
    let state = twoPlayerLiveState(player)
    state = reducer(state, { type: 'BID', actorId: 'host-1' })
    state = reducer(state, { type: 'PASS', actorId: 'guest-1' })
    expect(state.phase).toBe('result')
    expect(state.teams.find(team => team.id === 'csk')?.remaining).toBe(58)

    const guestAttempt = reducer(state, {
      type: 'CONFIGURE_PURSE',
      actorId: 'guest-1',
      settings: { ...DEFAULT_PURSE_SETTINGS, commonPurse: 150 },
    })
    expect(guestAttempt.teams.find(team => team.id === 'csk')?.purse).toBe(60)

    const configured = reducer(state, {
      type: 'CONFIGURE_PURSE',
      actorId: 'host-1',
      settings: { ...DEFAULT_PURSE_SETTINGS, commonPurse: 150 },
    })
    expect(configured.phase).toBe('result')
    expect(configured.teams.find(team => team.id === 'csk')?.purse).toBe(150)
    expect(configured.teams.find(team => team.id === 'csk')?.remaining).toBe(148)
    expect(configured.teams.find(team => team.id === 'mi')?.remaining).toBe(150)
    expect(configured.players).toHaveLength(1)
  })

  it('re-prices only unstarted retained lots when changed mid-auction', () => {
    let state = createInitialRoomState({ roomCode: 'LIVE02', hostId: 'host-1', hostName: 'Host', seed: 1234 })
    state = reducer(state, { type: 'JOIN_PARTICIPANT', participantId: 'guest-1', name: 'Friend' })
    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'host-1', teamId: 'csk' })
    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'guest-1', teamId: 'mi' })
    state = reducer(state, { type: 'START', actorId: 'host-1' })

    const retainedId = IPL_2027.retainedPlayers[0]!.id
    const currentBefore = state.players[state.lotIndex]!
    const configured = reducer(state, {
      type: 'CONFIGURE_RETAINED_PRICES',
      actorId: 'host-1',
      settings: { mode: 'manual', defaultPrice: 0.75, prices: { [retainedId]: 1.75 } },
    })

    expect(configured.phase).toBe('live')
    expect(configured.lotIndex).toBe(state.lotIndex)
    expect(configured.players.find(player => player.id === currentBefore.id)?.basePrice).toBe(currentBefore.basePrice)
    expect(configured.players.find(player => player.id === retainedId)?.basePrice).toBe(1.75)
  })

  it('rebuilds only unstarted lots when pool size changes mid-auction', () => {
    let state = createInitialRoomState({ roomCode: 'LIVE03', hostId: 'host-1', hostName: 'Host', seed: 1234 })
    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'host-1', teamId: 'csk' })
    state = reducer(state, { type: 'START', actorId: 'host-1' })
    expect(state.players).toHaveLength(466)
    const currentId = state.players[state.lotIndex]!.id

    const configured = reducer(state, {
      type: 'CONFIGURE_PURSE',
      actorId: 'host-1',
      settings: { ...state.purseSettings, auctionLength: 'quick' },
    })
    expect(configured.phase).toBe('live')
    expect(configured.players).toHaveLength(100)
    expect(configured.lotIndex).toBe(0)
    expect(configured.players[0]?.id).toBe(currentId)
  })

  it('resets to the lobby when the host switches mode mid-auction', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
    const state = twoPlayerLiveState(player)

    const guestAttempt = reducer(state, { type: 'SET_MODE', actorId: 'guest-1', mode: 'mini-2027' })
    expect(guestAttempt.phase).toBe('live')

    const switched = reducer(state, { type: 'SET_MODE', actorId: 'host-1', mode: 'mini-2027' })
    expect(switched.mode).toBe('mini-2027')
    expect(switched.phase).toBe('lobby')
    expect(switched.players).toHaveLength(282)
  })

  it('lets a late participant claim an open franchise mid-auction but not while leading a lot', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
    let state = twoPlayerLiveState(player)
    state = reducer(state, { type: 'JOIN_PARTICIPANT', participantId: 'late-1', name: 'Late' })
    state = reducer(state, { type: 'SELECT_TEAM', participantId: 'late-1', teamId: 'rcb' })
    expect(state.participants.find(p => p.id === 'late-1')?.teamId).toBe('rcb')
    expect(state.phase).toBe('live')

    state = reducer(state, { type: 'BID', actorId: 'host-1' })
    expect(state.leaderId).toBe('csk')
    const releaseAttempt = reducer(state, { type: 'SELECT_TEAM', participantId: 'host-1', teamId: null })
    expect(releaseAttempt.participants.find(p => p.id === 'host-1')?.teamId).toBe('csk')
  })
})

describe('upcoming tab in the auction room', () => {
  const auctionRoom = readFileSync(fileURLToPath(new URL('../src/components/AuctionRoom.tsx', import.meta.url)), 'utf8')

  it('offers an Upcoming tab beside Stage/Teams/Feed instead of a strip below the stage', () => {
    expect(auctionRoom).toContain("setMobileTab('upcoming')")
    expect(auctionRoom).toContain('Upcoming ({currentSetInfo.remainingCount})')
    expect(auctionRoom).toContain('upcoming-column')
    expect(auctionRoom).not.toContain('<CurrentSetStrip state={state} />')
    // Current set + auction sets live only in the upcoming column, not the stage rail.
    expect(auctionRoom.split('<CurrentSetRailSection state={state} />')).toHaveLength(2)
    expect(auctionRoom.split('<AuctionSetsRailSection state={state} />')).toHaveLength(2)
  })
})

describe('Phase 1 guardrails (no player images, no AI bidders)', () => {
  const auctionRoom = readFileSync(fileURLToPath(new URL('../src/components/AuctionRoom.tsx', import.meta.url)), 'utf8')
  const badges = readFileSync(fileURLToPath(new URL('../src/components/Badges.tsx', import.meta.url)), 'utf8')
  const app = readFileSync(fileURLToPath(new URL('../src/App.tsx', import.meta.url)), 'utf8')
  const engine = readFileSync(fileURLToPath(new URL('../src/domain/auction.ts', import.meta.url)), 'utf8')

  it('excludes player photos and AI bidder logic in Phase 1', () => {
    expect(badges).not.toContain('<img')
    expect(auctionRoom).not.toContain('<img')
    expect(app).not.toContain('PHOTO CREDITS')
    expect(engine).not.toContain('AI_TURN')
    expect(engine).not.toContain('prepareAI')
  })
})
