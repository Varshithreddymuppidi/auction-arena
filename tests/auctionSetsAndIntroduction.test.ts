import { describe, expect, it } from 'vitest'
import { classifyForScratch, isMarqueeSet, officialSetCode } from '../src/data/auctionSets.ts'
import evidence from '../src/data/retained-set-classification.json' with { type: 'json' }
import { DEFAULT_RETAINED_PRICE_SETTINGS, getModePlayers } from '../src/data/ipl2027.ts'
import { DEFAULT_PURSE_SETTINGS } from '../src/data/teams.ts'
import { createInitialRoomState, getAuctionSets, reducer } from '../src/domain/auction.ts'
import { introductionFrame, SET_INTRO_DURATION_MS } from '../src/domain/setIntroduction.ts'
import type { AuctionMode } from '../src/domain/types.ts'

function room(mode: AuctionMode = 'scratch', auctionLength: 'quick' | 'standard' | 'full' = 'full') {
  return createInitialRoomState({
    hostId: 'host', hostName: 'Host', mode, seed: 1234,
    purseSettings: { ...DEFAULT_PURSE_SETTINGS, auctionLength },
  })
}

describe('mode-specific set allocation', () => {
  it.each([['mini-2027', 282], ['scratch', 466]] as const)('preserves all %s source records and fields', (mode, count) => {
    const source = getModePlayers(mode, DEFAULT_RETAINED_PRICE_SETTINGS)
    const assigned = room(mode).players
    expect(assigned).toHaveLength(count)
    expect(new Set(assigned.map(player => player.id)).size).toBe(count)
    expect(new Set(assigned.map(player => player.name.toLowerCase())).size).toBe(count)
    const byId = new Map(source.map(player => [player.id, player]))
    for (const player of assigned) {
      expect(byId.has(player.id)).toBe(true)
      expect({ ...player, set: byId.get(player.id)?.set }).toEqual({ ...byId.get(player.id), set: byId.get(player.id)?.set })
    }
  })

  it('keeps Mini membership and stable set order within capped and uncapped partitions', () => {
    const original = getModePlayers('mini-2027', DEFAULT_RETAINED_PRICE_SETTINGS)
    const mini = room('mini-2027')
    const sets = (uncapped: boolean) => [...new Set(original
      .filter(player => player.category.startsWith('Uncapped') === uncapped).map(officialSetCode))]
    expect(getAuctionSets(mini).map(set => set.label)).toEqual([...sets(false), ...sets(true)])
    expect(mini.players.every(player => original.find(candidate => candidate.id === player.id)?.set === player.set)).toBe(true)
  })

  it('uses verified roles and current cap evidence without changing the original player', () => {
    const source = getModePlayers('scratch', DEFAULT_RETAINED_PRICE_SETTINGS)
    const retainedIds = new Set(source.filter(player => player.basePriceSource === 'custom-retained-start').map(player => player.id))
    for (const [id, [role, capped, citation, matches]] of Object.entries(evidence)) {
      expect(retainedIds.has(id)).toBe(true)
      expect(['BA', 'AL', 'WK', 'FA', 'SP']).toContain(role)
      expect(typeof capped).toBe('boolean')
      expect(typeof citation).toBe('string')
      if (matches !== undefined) expect(Number.isInteger(matches)).toBe(true)
    }
    const classify = (name: string) => classifyForScratch(source.find(player => player.name === name)!)
    expect(classify('Jack Edwards')).toEqual({ category: 'Capped Overseas', role: 'AL' })
    expect(classify('Eshan Malinga')).toEqual({ category: 'Capped Overseas', role: 'FA' })
    expect(classify('Kartik Sharma')).toEqual({ category: 'Uncapped Indian', role: 'WK' })
    expect(classify('Rahul Chahar')).toEqual({ category: 'Uncapped Indian', role: 'SP' })
    expect(classify('T. Natarajan')).toEqual({ category: 'Uncapped Indian', role: 'FA' })
    expect(classify('Auqib Dar')).toEqual({ category: 'Capped Indian', role: 'FA' })
    expect(classify('Manav Suthar')).toEqual({ category: 'Capped Indian', role: 'SP' })
    expect(classify('Kumar Kushagra')).toEqual({ category: 'Capped Indian', role: 'WK' })
    expect(source.find(player => player.name === 'Jack Edwards')?.category).toBe('Retained squad')
  })

  it.each([['quick', 100], ['standard', 200], ['full', 466]] as const)('keeps all eligible marquee players for %s', (length, count) => {
    const state = room('scratch', length)
    expect(state.players).toHaveLength(count)
    const marquee = state.players.filter(player => isMarqueeSet(player.set))
    expect(marquee).toEqual(state.players.slice(0, 24))
    expect(marquee).toHaveLength(24)
    expect(getAuctionSets(state).slice(0, 4).map(set => [set.label, set.count])).toEqual([
      ['MI1', 6], ['MI2', 6], ['MO1', 6], ['MO2', 6],
    ])
    expect(marquee.map(player => player.name)).toContain('Virat Kohli')
    expect(marquee.map(player => player.name)).toContain('Heinrich Klaasen')
    expect(marquee.find(player => player.name === 'David Miller')?.set).toBe('MO1')
    expect(marquee.find(player => player.name === 'Mitchell Marsh')?.set).toBe('MO2')
    expect(new Set(state.players.map(player => player.id)).size).toBe(count)
    expect(marquee.every(player => player.overseas === player.set?.startsWith('MO'))).toBe(true)
    expect(getAuctionSets(state).every(set => set.count <= 8)).toBe(true)
    const classifications = new Map(getModePlayers('scratch', DEFAULT_RETAINED_PRICE_SETTINGS)
      .map(player => [player.id, classifyForScratch(player)]))
    const queued = state.players.map(player => classifications.get(player.id)!)
    const firstUncapped = queued.findIndex(player => player.category?.startsWith('Uncapped'))
    expect(firstUncapped).toBeGreaterThan(0)
    expect(queued.slice(0, firstUncapped).every(player => player.category?.startsWith('Capped'))).toBe(true)
    expect(queued.slice(firstUncapped).every(player => player.category?.startsWith('Uncapped'))).toBe(true)
    for (const [index, player] of state.players.entries()) {
      const { category, role } = queued[index]!
      expect(role).toBeDefined()
      if (!isMarqueeSet(player.set)) {
        const prefix = category!.split(' ').map(word => word[0]).join('')
        expect(player.set).toMatch(new RegExp('^' + prefix + role + '[1-9][0-9]*$'))
      }
    }
  })
})

describe('set introduction', () => {
  function start() {
    const claimed = reducer(room(), { type: 'SELECT_TEAM', participantId: 'host', teamId: 'csk' })
    return reducer(claimed, { type: 'START', actorId: 'host', now: 1000 })
  }

  it('holds the name, fades, counts down, then fades out the start message', () => {
    const intro = start().introduction!
    expect(intro.startedAt).toBe(1000)
    expect(intro.endsAt).toBe(1000 + SET_INTRO_DURATION_MS)
    expect(introductionFrame(intro, 2999)).toEqual({ kind: 'name', opacity: 1 })
    expect(introductionFrame(intro, 3150)).toEqual({ kind: 'name', opacity: 0.5 })
    for (let step = 0; step < 3; step++) {
      expect(introductionFrame(intro, 3300 + 1000 * step)).toMatchObject({ kind: 'countdown', count: 3 - step })
    }
    expect(introductionFrame(intro, 6300)).toMatchObject({ kind: 'start', opacity: 1 })
    expect(introductionFrame(intro, intro.endsAt)).toMatchObject({ kind: 'start', opacity: 0 })
  })

  it('freezes bidding and clock through a host pause, resumes, and resets cleanly', () => {
    const started = start()
    const endsAt = started.introduction!.endsAt
    expect(reducer(started, { type: 'BID', actorId: 'host', now: 1001 })).toBe(started)
    expect(reducer(started, { type: 'PASS', actorId: 'host', now: 1001 })).toBe(started)
    expect(reducer(started, { type: 'TICK', now: endsAt - 1 })).toBe(started)
    expect(reducer(started, { type: 'FINISH_INTRODUCTION', now: endsAt - 1 })).toBe(started)
    const paused = reducer(started, { type: 'TOGGLE_PAUSE', actorId: 'host', now: 1500 })
    expect(paused.introduction?.pausedAt).toBe(1500)
    expect(reducer(paused, { type: 'FINISH_INTRODUCTION', now: endsAt })).toBe(paused)
    const resumed = reducer(paused, { type: 'TOGGLE_PAUSE', actorId: 'host', now: endsAt + 500 })
    const live = reducer(resumed, { type: 'FINISH_INTRODUCTION', now: resumed.introduction!.endsAt })
    expect(resumed.introduction?.endsAt).toBe(endsAt + endsAt - 1000)
    expect(live.introduction).toBeUndefined()
    expect(live.seconds).toBe(started.seconds)
    expect(reducer(live, { type: 'TICK' }).seconds).toBe(started.seconds - 1)
    expect(reducer(live, { type: 'BID', actorId: 'host' }).currentBid).toBeGreaterThan(0)
    const reset = reducer(paused, { type: 'RESET', actorId: 'host' })
    expect(reset.phase).toBe('lobby')
    expect(reset.introduction).toBeUndefined()
    expect(reducer(reset, { type: 'FINISH_INTRODUCTION', now: endsAt })).toBe(reset)
  })

  it('introduces the next set once and skips introductions within a set', () => {
    const started = start()
    const live = reducer(started, { type: 'FINISH_INTRODUCTION', now: started.introduction!.endsAt })
    let state = live
    for (let lot = 0; lot < 6; lot++) {
      const settled = reducer({ ...state, seconds: 1 }, { type: 'TICK' })
      expect(settled.phase).toBe('result')
      state = reducer(settled, { type: 'NEXT_LOT', now: 10000 + lot })
      if (lot < 5) expect(state.introduction).toBeUndefined()
    }
    expect(state.introduction).toMatchObject({ code: 'MI2', opening: false, startedAt: 10005 })
    expect(state.seconds).toBe(live.seconds)
  })
})
