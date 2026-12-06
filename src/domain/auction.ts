import { DEFAULT_PURSE_SETTINGS } from '../data/teams'
import { RULES, SCORE_CONFIG } from './rules'
import { DEFAULT_RETAINED_PRICE_SETTINGS, RETAINED_PRICE_FLOOR, createModeTeams, getModePlayers } from '../data/ipl2027'
import type { Action, AuctionLength, AuctionMode, AuctionState, Player, PurseSettings, RetainedPriceSettings, Team } from './types'

const DEFAULT_SEED = 0x1a2b3c4d
const roundMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100
const userTeam = (s: AuctionState) => s.teams.find(t => t.isUser)!
const currentPlayer = (s: AuctionState) => s.players[s.lotIndex]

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
  return { index:(draw.seed - 1) % size, seed:draw.seed }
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

function orderPool(playerPool:Player[], seed: number): { items: Player[]; seed: number } {
  let nextSeed = seed
  const marquee = shuffle(playerPool.filter(player => (player.rating ?? 0) >= 93), nextSeed)
  nextSeed = marquee.seed
  const ordered = [...marquee.items]
  const categories: Player['category'][] = ['Capped Indian', 'Capped Overseas', 'Uncapped Indian', 'Uncapped Overseas']
  const roles: Player['role'][] = ['Batter', 'WK-Batter', 'All-rounder', 'Bowler']
  for (const category of categories) {
    for (const role of roles) {
      const group = shuffle(playerPool.filter(player => (player.rating ?? 0) < 93 && player.category === category && player.role === role), nextSeed)
      nextSeed = group.seed
      ordered.push(...group.items)
    }
  }
  const retained = shuffle(playerPool.filter(player => player.category === 'Retained squad'), nextSeed)
  nextSeed = retained.seed
  ordered.push(...retained.items)
  return { items:ordered, seed:nextSeed }
}

function scratchPlayerPool(retainedPrices:RetainedPriceSettings,length:AuctionLength):Player[] {
  const pool=getModePlayers('scratch',retainedPrices)
  const requested=length==='quick'?100:length==='standard'?200:pool.length
  if(requested>=pool.length)return pool
  const stride=pool.length/requested
  return Array.from({length:requested},(_,index)=>pool[Math.floor(index*stride)])
}

const lotSeconds = (s: AuctionState) => s.secondChanceStarted ? Math.ceil(RULES.openSeconds / 2) : RULES.openSeconds
const bidSeconds = (s: AuctionState) => s.secondChanceStarted ? Math.ceil(RULES.bidSeconds / 2) : RULES.bidSeconds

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

export const isOverseasPlayer = (player:Player) => player.overseas ?? player.category.endsWith('Overseas')

export function nextBidAmount(currentBid: number, basePrice: number): number {
  if (currentBid <= 0) return roundMoney(Math.max(RULES.minPrice, basePrice))
  const increment = RULES.bidLadder.find(step => currentBid < step.below)?.increment ?? 1
  return roundMoney(currentBid + increment)
}

function bidReserve(team: Team): number {
  return roundMoney(Math.max(0, team.minSquad - team.players.length - 1) * RULES.minimumReservePerSlot)
}

function eligible(team: Team, player: Player, amount: number): boolean {
  return team.players.length < team.maxSquad
    && (!isOverseasPlayer(player) || team.players.filter(isOverseasPlayer).length < team.maxOverseas)
    && team.remaining - amount + 0.000001 >= bidReserve(team)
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
  }
  return { ...s, ai, seed }
}

export const initialState = (
  seed = DEFAULT_SEED,
  purseSettings: PurseSettings = DEFAULT_PURSE_SETTINGS,
  userTeamId = 'csk',
  mode:AuctionMode = 'scratch',
  retainedPriceSettings:RetainedPriceSettings = DEFAULT_RETAINED_PRICE_SETTINGS,
): AuctionState => {
  const selectedPool=mode==='scratch'?scratchPlayerPool(retainedPriceSettings,purseSettings.auctionLength??'full'):getModePlayers(mode, retainedPriceSettings)
  const ordered = orderPool(selectedPool, seed)
  return {
    teams:createModeTeams(mode, userTeamId, purseSettings), players:ordered.items, phase:'lobby', lotIndex:0,
    currentBid:0, leaderId:null, seconds:RULES.openSeconds, maxSeconds:RULES.openSeconds, bidHistory:[], results:[], userPassed:false,
    announcement:null, hammer:0, ai:{}, seed:ordered.seed, unsoldPlayers:[], secondChanceStarted:false,
    purseSettings:{ ...purseSettings, teamPurses:{ ...purseSettings.teamPurses } },
    retainedPriceSettings:{ ...retainedPriceSettings, prices:{ ...retainedPriceSettings.prices } },
    mode,
  }
}

function nextLot(s: AuctionState, soldTo: string | null, price: number): AuctionState {
  const player = currentPlayer(s)
  if (!player) return s
  const result = { player, soldTo, price:roundMoney(price) }
  const teams = soldTo
    ? s.teams.map(team => team.id === soldTo ? { ...team, remaining:roundMoney(team.remaining - price), players:[...team.players, { ...player, purchasePrice:roundMoney(price) }] } : team)
    : s.teams
  const results = [...s.results, result]
  const lotIndex = s.lotIndex + 1
  return {
    ...s, teams, results, lotIndex, phase:'result', currentBid:0, leaderId:null,
    seconds:lotSeconds(s), maxSeconds:lotSeconds(s), bidHistory:[], userPassed:false, ai:{},
    unsoldPlayers:!soldTo && !s.secondChanceStarted ? [...s.unsoldPlayers, player] : s.unsoldPlayers,
    hammer:s.hammer + 1,
    announcement:soldTo
      ? { text:`${player.name} SOLD to ${teams.find(t => t.id === soldTo)?.short} for ₹${roundMoney(price)} Cr`, type:'sold' }
      : { text:`${player.name} goes UNSOLD`, type:'unsold' },
  }
}

function placeBid(s: AuctionState, teamId: string): AuctionState {
  if (teamId === s.leaderId) return s
  const player = currentPlayer(s)
  const team = s.teams.find(t => t.id === teamId)
  if (!team || !player || !eligible(team, player, nextBidAmount(s.currentBid, player.basePrice))) return s
  if (team.isUser && s.userPassed) return s
  const amount = nextBidAmount(s.currentBid, player.basePrice)
  return {
    ...s, currentBid:amount, leaderId:teamId, seconds:bidSeconds(s), maxSeconds:bidSeconds(s),
    bidHistory:[...s.bidHistory, { teamId, amount, at:s.hammer * 1000 + s.bidHistory.length }], announcement:null,
  }
}

export function reducer(s: AuctionState, action: Action): AuctionState {
  switch (action.type) {
    case 'SELECT_TEAM':
      return s.phase === 'lobby' && s.teams.some(team => team.id === action.teamId)
        ? { ...s, teams:s.teams.map(team => ({ ...team, isUser:team.id === action.teamId })) }
        : s
    case 'SET_MODE':
      return initialState(DEFAULT_SEED, s.purseSettings, userTeam(s).id, action.mode, s.retainedPriceSettings)
    case 'CONFIGURE_PURSE': {
      if (s.phase !== 'lobby' || s.mode !== 'scratch') return s
      const clampPurse = (amount: number) => Number.isFinite(amount) ? roundMoney(Math.max(100, Math.min(180, amount))) : DEFAULT_PURSE_SETTINGS.commonPurse
      const enteringIndividual = s.purseSettings.mode === 'common' && action.settings.mode === 'individual'
      const hasIndividualEdits = s.teams.some(team => action.settings.teamPurses[team.id] !== s.purseSettings.teamPurses[team.id])
      const settings: PurseSettings = {
        mode:action.settings.mode === 'individual' ? 'individual' : 'common',
        commonPurse:clampPurse(action.settings.commonPurse),
        teamPurses:Object.fromEntries(s.teams.map(team => [team.id, clampPurse(enteringIndividual && !hasIndividualEdits ? team.purse : action.settings.teamPurses[team.id] ?? action.settings.commonPurse)])),
        auctionLength:action.settings.auctionLength==='quick'||action.settings.auctionLength==='standard'?action.settings.auctionLength:'full',
      }
      const teams = s.teams.map(team => {
        const purse = settings.mode === 'common' ? settings.commonPurse : settings.teamPurses[team.id]
        return { ...team, purse, remaining:purse }
      })
      const lengthChanged=settings.auctionLength!==s.purseSettings.auctionLength
      const pool=lengthChanged?orderPool(scratchPlayerPool(s.retainedPriceSettings,settings.auctionLength),DEFAULT_SEED):null
      return { ...s, purseSettings:settings, teams, ...(pool?{players:pool.items,seed:pool.seed,lotIndex:0}: {}) }
    }
    case 'CONFIGURE_RETAINED_PRICES': {
      if (s.phase !== 'lobby' || s.mode !== 'scratch') return s
      const clampPrice = (price:number) => Number.isFinite(price) ? roundMoney(Math.max(RETAINED_PRICE_FLOOR, Math.min(2, price))) : DEFAULT_RETAINED_PRICE_SETTINGS.defaultPrice
      const settings:RetainedPriceSettings = {
        mode:action.settings.mode === 'manual' ? 'manual' : 'default',
        defaultPrice:clampPrice(action.settings.defaultPrice),
        prices:Object.fromEntries(Object.entries(action.settings.prices).map(([id, price]) => [id, clampPrice(price)])),
      }
      return { ...s, retainedPriceSettings:settings, players:orderPool(scratchPlayerPool(settings,s.purseSettings.auctionLength), s.seed).items, lotIndex:0, currentBid:0, leaderId:null, ai:{} }
    }
    case 'START':
      return s.phase === 'lobby' ? prepareAI({ ...s, phase:'live', seconds:lotSeconds(s), maxSeconds:lotSeconds(s), announcement:{ text:'The auction is live. Let the bidding begin.', type:'info' } }) : s
    case 'TOGGLE_PAUSE': return s.phase === 'live' ? { ...s, phase:'paused' } : s.phase === 'paused' ? { ...s, phase:'live' } : s
    case 'RESET': return initialState(DEFAULT_SEED, s.purseSettings, userTeam(s).id, s.mode, s.retainedPriceSettings)
    case 'NEXT_LOT': {
      if (s.phase !== 'result') return s
      if (s.teams.every(team => team.players.length >= team.maxSquad)) return { ...s, phase:'complete', announcement:null }
      if (s.lotIndex >= s.players.length) {
        if (!s.secondChanceStarted && s.unsoldPlayers.length) {
          return prepareAI({ ...s, players:[...s.players, ...s.unsoldPlayers], unsoldPlayers:[], secondChanceStarted:true, phase:'live', announcement:null, seconds:Math.ceil(RULES.openSeconds / 2), maxSeconds:Math.ceil(RULES.openSeconds / 2) })
        }
        return { ...s, phase:'complete', announcement:null }
      }
      return prepareAI({ ...s, phase:'live', announcement:null, seconds:lotSeconds(s), maxSeconds:lotSeconds(s) })
    }
    case 'BID': return s.phase === 'live' ? placeBid(s, action.teamId) : s
    case 'AI_TURN': {
      if (s.phase !== 'live' || action.teamId === s.leaderId) return s
      const team = s.teams.find(t => t.id === action.teamId && !t.isUser)
      const player = currentPlayer(s)
      if (!team || !player) return s
      const amount = nextBidAmount(s.currentBid, player.basePrice)
      if (!eligible(team, player, amount) || amount > (s.ai[team.id] ?? 0)) return s
      const hesitation = random(s.seed)
      const advanced = { ...s, seed:hesitation.seed }
      return hesitation.value < 0.4 ? advanced : placeBid(advanced, team.id)
    }
    case 'PASS': return s.phase === 'live' && s.leaderId !== userTeam(s).id ? { ...s, userPassed:true, announcement:{ text:'You are out on this player', type:'info' } } : s
    case 'TICK': {
      if (s.phase !== 'live') return s
      if (s.seconds > 1) return { ...s, seconds:s.seconds - 1 }
      return nextLot(s, s.leaderId, s.currentBid)
    }
    case 'CLEAR_ANNOUNCEMENT': return { ...s, announcement:null }
  }
}

export const getCurrentPlayer = (s: AuctionState) => s.players[s.lotIndex] ?? null
export const getUserTeam = (s: AuctionState) => userTeam(s)
export const getTeam = (s: AuctionState, id: string | null) => s.teams.find(t => t.id === id) ?? null
export const canUserBid = (s: AuctionState) => {
  const player = getCurrentPlayer(s)
  const team = userTeam(s)
  if (!player || s.phase !== 'live' || s.userPassed || s.leaderId === team.id) return false
  return eligible(team, player, nextBidAmount(s.currentBid, player.basePrice))
}
export const soldCount = (s: AuctionState) => s.results.filter(result => result.soldTo).length

export function getCallout(s: AuctionState): string | null {
  if (s.phase !== 'live' || !s.leaderId) return null
  if (s.seconds <= 2) return 'FINAL CALL'
  if (s.seconds <= 4) return 'GOING TWICE'
  if (s.seconds <= 6) return 'GOING ONCE'
  return null
}

export function getEligibleAITeamIds(s: AuctionState): string[] {
  const player = currentPlayer(s)
  if (!player || s.phase !== 'live') return []
  const amount = nextBidAmount(s.currentBid, player.basePrice)
  return s.teams.filter(team => !team.isUser && team.id !== s.leaderId
    && eligible(team, player, amount) && amount <= (s.ai[team.id] ?? 0)).map(team => team.id)
}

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
  return {
    teams:teamReports,
    totalSpend:roundMoney(teamReports.reduce((sum, report) => sum + report.spend, 0)),
    highestSale,
    soldCount:s.results.filter(result => result.soldTo).length,
    unsoldCount:s.results.filter(result => !result.soldTo).length,
    incompleteSquads:teamReports.filter(report => !report.squadComplete).length,
  }
}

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
