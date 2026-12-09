import officialData from './ipl2027.json' with { type: 'json' }
import valuationData from './retained-valuations.json' with { type: 'json' }
import { players as legacyProfiles } from './players.ts'
import type { AuctionMode, Player, PurseSettings, RetainedPriceSettings, Team } from '../domain/types.ts'
import { createTeams } from './teams.ts'

type AuctionRecord = Omit<Player, 'basePrice' | 'rating' | 'matches' | 'runs' | 'wickets'> & {
  basePrice:number
  basePriceSource:'official-auction-list'
  rating:null
  matches:null
  runs:null
  wickets:null
  auctionSerial:number
  internationalCaps:number[]
  set:string
}
type RetainedRecord = { id:string; name:string; teamId:string; overseas:boolean; traded:boolean; contractSalaryLakh:number }
type FranchiseRecord = { id:string; short:string; name:string; purse:number; maxSquad:number; minSquad:number; maxOverseas:number; retainedPlayers:RetainedRecord[]; retainedCount:number; overseasRetained:number; squadVacancies:number; overseasVacancies:number }
type OfficialData = { season:number; purseSnapshotDate:string; sources:{ auctionList:string; retainedList:string; officialOverview:string }; officialCounts:{ auctionListed:number; retained:number; total:number }; franchises:FranchiseRecord[]; auctionPlayers:AuctionRecord[]; retainedPlayers:RetainedRecord[] }

export const IPL_2027 = officialData as OfficialData
export const RETAINED_PRICE_FLOOR = 0.75
export const MINIMUM_SCRATCH_PURSE = 100
export const DEFAULT_RETAINED_PRICE_SETTINGS: RetainedPriceSettings = { mode:'default', defaultPrice:RETAINED_PRICE_FLOOR, prices:{} }
type RetainedValuation = { id:string; officialRetentionSalary:number; estimatedBasePrice:number; estimatedMarketValue:number; valuationReason:string; franchiseTenureSeasons:number|null; franchiseTenureStartYear:number|null; franchiseTenureEndYear:number|null }
const valuationById = new Map((valuationData as RetainedValuation[]).map(valuation => [valuation.id, valuation]))
export const getEstimatedRetainedBasePrice = (id:string) => valuationById.get(id)?.estimatedBasePrice ?? RETAINED_PRICE_FLOOR

const normalize = (name:string) => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const legacyByName = new Map(legacyProfiles.map(player => [normalize(player.name), player]))
const auctionStartingPrice = (category:Player['category'], price:number) => category.startsWith('Uncapped') ? 0.3 : Math.min(2, price)
const accent = (player:AuctionRecord|RetainedRecord) => legacyByName.get(normalize(player.name))?.accent ?? '#b29154'
const profileFields = (name:string) => {
  const profile = legacyByName.get(normalize(name))
  return profile ? {
    role:profile.role, batting:profile.batting, bowling:profile.bowling,
    rating:profile.rating, matches:profile.matches, runs:profile.runs, wickets:profile.wickets,
    country:profile.country, countryCode:profile.countryCode, category:profile.category,
    photoKey:profile.id,
  } : null
}

const fromOfficialAuctionRecord = (record:AuctionRecord):Player => {
  const profile = profileFields(record.name)
  return {
    ...record,
    ...(profile ?? {}),
    id:record.id,
    name:record.name,
    country:record.country,
    countryCode:record.countryCode,
    category:record.category,
    role:record.role,
    batting:record.batting,
    bowling:record.bowling,
    basePrice:auctionStartingPrice(record.category, record.basePrice),
    basePriceSource:'official-auction-list',
    scoreComponents:{ international:null, domestic:null, ipl:null, form:null },
    statsAsOf:null,
    rating:profile?.rating,
    matches:profile?.matches,
    runs:profile?.runs,
    wickets:profile?.wickets,
    accent:accent(record),
    initials:legacyByName.get(normalize(record.name))?.initials ?? record.initials,
    overseas:record.overseas,
  }
}

const retainedBase = (record:RetainedRecord, startingPrice:number, source:Player['basePriceSource']):Player => {
  const profile = profileFields(record.name)
  const valuation = valuationById.get(record.id)
  return {
    id:record.id,
    name:record.name,
    country:profile?.country ?? (record.overseas ? 'International' : 'India'),
    countryCode:profile?.countryCode ?? (record.overseas ? 'xx' : 'in'),
    category:profile?.category ?? 'Retained squad',
    scoreComponents:{ international:null, domestic:null, ipl:null, form:null },
    statsAsOf:null,
    role:profile?.role ?? 'Unknown',
    batting:profile?.batting ?? 'Not listed',
    bowling:profile?.bowling ?? 'Not listed',
    basePrice:source==='retained-contract'?startingPrice:Math.min(2,Math.max(RETAINED_PRICE_FLOOR,startingPrice)),
    basePriceSource:source,
    rating:profile?.rating,
    matches:profile?.matches,
    runs:profile?.runs,
    wickets:profile?.wickets,
    accent:accent(record),
    initials:legacyByName.get(normalize(record.name))?.initials ?? record.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase(),
    photoKey:profile?.photoKey,
    overseas:record.overseas,
    officialRetentionSalary:valuation?.officialRetentionSalary,
    estimatedBasePrice:valuation?.estimatedBasePrice,
    estimatedMarketValue:valuation?.estimatedMarketValue,
    valuationReason:valuation?.valuationReason,
    franchiseTenureSeasons:valuation?.franchiseTenureSeasons,
    franchiseTenureStartYear:valuation?.franchiseTenureStartYear,
    franchiseTenureEndYear:valuation?.franchiseTenureEndYear,
  }
}

export const IPL_2027_AUCTION_PLAYERS:Player[] = IPL_2027.auctionPlayers.map(fromOfficialAuctionRecord)

export function getModePlayers(mode:AuctionMode, retainedPrices:RetainedPriceSettings):Player[] {
  if (mode === 'mini-2027') return IPL_2027_AUCTION_PLAYERS
  const retained = IPL_2027.retainedPlayers.map(record => {
    const estimated = getEstimatedRetainedBasePrice(record.id)
    const configuredFloor = Math.max(RETAINED_PRICE_FLOOR, retainedPrices.defaultPrice)
    const price = Math.max(configuredFloor, retainedPrices.mode === 'manual' ? retainedPrices.prices[record.id] ?? estimated : estimated)
    return retainedBase(record, price, 'custom-retained-start')
  })
  return [...IPL_2027_AUCTION_PLAYERS, ...retained]
}

export function getRetainedPlayer(record:RetainedRecord):Player {
  const contract = record.contractSalaryLakh / 100
  return {
    ...retainedBase(record, contract, 'retained-contract'),
    purchasePrice:contract,
  }
}

export function createModeTeams(mode:AuctionMode, purseSettings:PurseSettings):Team[] {
  const generated = createTeams(purseSettings)
  if (mode === 'scratch') return generated
  return generated.map(team => {
    const franchise = IPL_2027.franchises.find(candidate => candidate.id === team.id)!
    return {
      ...team,
      purse:franchise.purse,
      remaining:franchise.purse,
      minSquad:franchise.minSquad,
      maxSquad:franchise.maxSquad,
      maxOverseas:franchise.maxOverseas,
      players:franchise.retainedPlayers.map(getRetainedPlayer),
    }
  })
}
