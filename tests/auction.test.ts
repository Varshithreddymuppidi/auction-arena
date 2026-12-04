import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DEFAULT_PURSE_SETTINGS, RULES } from '../src/data/teams'
import { players } from '../src/data/players'
import { canUserBid, getAuctionAnalytics, getEligibleAITeamIds, initialState, reducer } from '../src/domain/auction'
import type { AuctionState, Player, PurseSettings } from '../src/domain/types'

function liveState(player: Player, purse = 60): AuctionState {
  const initial = initialState(1234)
  return {
    ...initial,
    phase:'live',
    players:[player],
    lotIndex:0,
    teams:initial.teams.map(team => ({
      ...team,
      purse:team.id === 'csk' ? purse : 60,
      remaining:team.id === 'csk' ? purse : 60,
      isUser:team.id === 'csk',
    })),
    ai:{},
  }
}

describe('auction purse configuration', () => {
  it('exposes IPL-sized squad and overseas limits', () => {
    expect(RULES.minSquad).toBe(18)
    expect(RULES.maxSquad).toBe(25)
    expect(RULES.maxOverseas).toBe(8)
  })

  it('applies shared and individual purses to the real team roster', () => {
    const state = initialState()
    const common = reducer(state, { type:'CONFIGURE_PURSE', settings:{ ...DEFAULT_PURSE_SETTINGS, commonPurse:90 } })
    expect(common.teams.every(team => team.purse === 90 && team.remaining === 90)).toBe(true)
    const individualMode: PurseSettings = { ...common.purseSettings, mode:'individual' }
    const individual = reducer(common, { type:'CONFIGURE_PURSE', settings:individualMode })
    expect(individual.teams.every(team => team.purse === 90)).toBe(true)
    const tailored = reducer(individual, { type:'CONFIGURE_PURSE', settings:{ ...individual.purseSettings, teamPurses:{ ...individual.purseSettings.teamPurses, csk:110, mi:75 } } })
    expect(tailored.teams.find(team => team.id === 'csk')?.purse).toBe(110)
    expect(tailored.teams.find(team => team.id === 'mi')?.purse).toBe(75)
    expect(tailored.teams.find(team => team.id === 'rcb')?.purse).toBe(90)
  })

  it('preserves selected franchise and purse settings after reset', () => {
    let state = initialState()
    state = reducer(state, { type:'SELECT_TEAM', teamId:'mi' })
    state = reducer(state, { type:'CONFIGURE_PURSE', settings:{ ...DEFAULT_PURSE_SETTINGS, commonPurse:85 } })
    state = reducer(state, { type:'START' })
    state = reducer(state, { type:'RESET' })
    expect(state.phase).toBe('lobby')
    expect(state.teams.find(team => team.isUser)?.id).toBe('mi')
    expect(state.teams.every(team => team.purse === 85)).toBe(true)
  })

  it('reserves enough purse to keep a roster able to reach its minimum', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
    const state = liveState(player, 5.39)
    expect(canUserBid(state)).toBe(false)
    const exactReserve = liveState(player, 5.4)
    expect(canUserBid(exactReserve)).toBe(true)
    let afterPurchase = reducer(exactReserve, { type:'BID', teamId:'csk' })
    for (let tick = 0; tick < RULES.bidSeconds; tick += 1) afterPurchase = reducer(afterPurchase, { type:'TICK' })
    const user = afterPurchase.teams.find(team => team.id === 'csk')!
    expect(user.remaining).toBeGreaterThanOrEqual(Math.round((user.minSquad - user.players.length) * RULES.minPrice * 100) / 100)
  })

  it('enforces overseas and maximum squad slots', () => {
    const overseasPlayer = players.find(candidate => candidate.category.endsWith('Overseas'))!
    const state = liveState(overseasPlayer)
    const user = state.teams.find(team => team.isUser)!
    const fullOverseas = { ...user, players:Array.from({ length:8 }, (_, index) => ({ ...overseasPlayer, id:`owned-${index}` })) }
    const fullRoster = { ...user, players:Array.from({ length:25 }, (_, index) => ({ ...players[0], id:`owned-${index}` })) }
    expect(canUserBid({ ...state, teams:state.teams.map(team => team.id === user.id ? fullOverseas : team) })).toBe(false)
    expect(canUserBid({ ...state, teams:state.teams.map(team => team.id === user.id ? fullRoster : team) })).toBe(false)
  })
})

describe('AI eligibility, lot resolution and analytics', () => {
  it('only offers AI teams whose limit and squad rules permit the next bid', () => {
    const state = liveState(players.find(player => player.id === 'p2')!)
    const aiTeam = state.teams.find(team => !team.isUser)!
    const limited = { ...state, ai:{ [aiTeam.id]:1.99 } }
    expect(getEligibleAITeamIds(limited)).not.toContain(aiTeam.id)
    const ready = { ...state, ai:{ [aiTeam.id]:2 } }
    expect(getEligibleAITeamIds(ready)).toContain(aiTeam.id)
    expect(getEligibleAITeamIds({ ...ready, leaderId:aiTeam.id })).not.toContain(aiTeam.id)
    const aiBids = Array.from({ length:40 }, (_, seed) => reducer({ ...ready, seed:(0x9e3779b9*(seed+1))>>>0 }, { type:'AI_TURN', teamId:aiTeam.id }))
    const successfulBid = aiBids.find(candidate => candidate.bidHistory.length > 0)
    expect(successfulBid?.leaderId).toBe(aiTeam.id)
    expect(successfulBid?.currentBid).toBeLessThanOrEqual(ready.ai[aiTeam.id])
  })

  it('records SOLD and UNSOLD results and returns each unsold player only once', () => {
    const player = players.find(candidate => candidate.id === 'p2')!
    const sold = { ...liveState(player), leaderId:'csk', currentBid:2, seconds:1 }
    const soldResult = reducer(sold, { type:'TICK' })
    expect(soldResult.phase).toBe('result')
    expect(soldResult.results.at(-1)?.soldTo).toBe('csk')
    expect(soldResult.teams.find(team => team.id === 'csk')?.remaining).toBe(58)

    let state = { ...liveState(player), seconds:1 }
    state = reducer(state, { type:'TICK' })
    expect(state.results.at(-1)?.soldTo).toBeNull()
    expect(state.unsoldPlayers).toHaveLength(1)
    state = reducer(state, { type:'NEXT_LOT' })
    expect(state.secondChanceStarted).toBe(true)
    expect(state.players.at(-1)?.id).toBe(player.id)
    state = reducer({ ...state, seconds:1, leaderId:null, currentBid:0 }, { type:'TICK' })
    expect(state.unsoldPlayers).toHaveLength(0)
    state = reducer(state, { type:'NEXT_LOT' })
    expect(state.phase).toBe('complete')
    expect(state.results).toHaveLength(2)
  })

  it('summarizes post-auction squad and sale analytics', () => {
    const state = liveState(players.find(player => player.id === 'p2')!)
    const team = state.teams[0]
    const acquired = { ...players[0], purchasePrice:10 }
    const report = getAuctionAnalytics({
      ...state,
      teams:state.teams.map(candidate => candidate.id === team.id ? { ...candidate, players:[acquired], remaining:50 } : candidate),
      results:[{ player:acquired, soldTo:team.id, price:10 }],
    })
    expect(report.soldCount).toBe(1)
    expect(report.highestSale?.price).toBe(10)
    expect(report.totalSpend).toBe(10)
    expect(report.incompleteSquads).toBe(10)
  })
})

describe('result animation requirements', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/auction-effects.css', import.meta.url)), 'utf8')
  const app = readFileSync(fileURLToPath(new URL('../src/App.tsx', import.meta.url)), 'utf8')

  it('includes hammer, gold announcement, squad flight, and unsold dissolve animations', () => {
    expect(css).toContain('@keyframes hammer-strike')
    expect(css).toContain('@keyframes gold-announcement')
    expect(css).toContain('@keyframes portrait-to-squad')
    expect(css).toContain('@keyframes unsold-dissolve')
    expect(app).toContain('<ResultAnimation player={lastResult.player}')
  })
})
