import { RULES } from '../domain/rules'
import type { ClockSettings, PurseSettings, Team } from '../domain/types'

export { RULES } from '../domain/rules'

export const CLOCK_PRESETS: Record<ClockSettings['preset'], ClockSettings> = {
  fast: { preset: 'fast', openSeconds: 8, bidSeconds: 6 },
  standard: { preset: 'standard', openSeconds: 12, bidSeconds: 9 },
  relaxed: { preset: 'relaxed', openSeconds: 16, bidSeconds: 12 },
}
export { RULES } from '../domain/rules'

export const CLOCK_PRESETS: Record<ClockSettings['preset'], ClockSettings> = {
  fast: { preset: 'fast', openSeconds: 8, bidSeconds: 6 },
  standard: { preset: 'standard', openSeconds: 12, bidSeconds: 9 },
  relaxed: { preset: 'relaxed', openSeconds: 16, bidSeconds: 12 },
}

type TeamSeed = Pick<Team, 'id' | 'name' | 'short' | 'city' | 'primaryColor' | 'secondaryColor'>

const franchises: TeamSeed[] = [
  { id: 'csk', name: 'Chennai Super Kings', short: 'CSK', city: 'CHENNAI', primaryColor: '#f9cd05', secondaryColor: '#0081e9' },
  { id: 'mi', name: 'Mumbai Indians', short: 'MI', city: 'MUMBAI', primaryColor: '#004ba0', secondaryColor: '#d1ab3e' },
  { id: 'rcb', name: 'Royal Challengers Bengaluru', short: 'RCB', city: 'BENGALURU', primaryColor: '#ec1c24', secondaryColor: '#171717' },
  { id: 'kkr', name: 'Kolkata Knight Riders', short: 'KKR', city: 'KOLKATA', primaryColor: '#3a225d', secondaryColor: '#b3a123' },
  { id: 'srh', name: 'Sunrisers Hyderabad', short: 'SRH', city: 'HYDERABAD', primaryColor: '#f26522', secondaryColor: '#171717' },
  { id: 'dc', name: 'Delhi Capitals', short: 'DC', city: 'DELHI', primaryColor: '#17479e', secondaryColor: '#ef1b23' },
  { id: 'pbks', name: 'Punjab Kings', short: 'PBKS', city: 'MOHALI', primaryColor: '#ed1b24', secondaryColor: '#a7a9ac' },
  { id: 'rr', name: 'Rajasthan Royals', short: 'RR', city: 'JAIPUR', primaryColor: '#ea1a85', secondaryColor: '#254aa5' },
  { id: 'gt', name: 'Gujarat Titans', short: 'GT', city: 'AHMEDABAD', primaryColor: '#1b2133', secondaryColor: '#b5a36a' },
  { id: 'lsg', name: 'Lucknow Super Giants', short: 'LSG', city: 'LUCKNOW', primaryColor: '#a72056', secondaryColor: '#00aeef' },
]

export const DEFAULT_PURSE_SETTINGS: PurseSettings = {
  mode: 'common',
  commonPurse: RULES.purse,
  teamPurses: Object.fromEntries(franchises.map(team => [team.id, RULES.purse])),
  auctionLength: 'full',
}

export const createTeams = (settings: PurseSettings = DEFAULT_PURSE_SETTINGS): Team[] =>
  franchises.map(team => {
    const purse = settings.mode === 'common' ? settings.commonPurse : settings.teamPurses[team.id] ?? settings.commonPurse
    return {
      ...team,
      purse,
      remaining: purse,
      minSquad: RULES.minSquad,
      maxSquad: RULES.maxSquad,
      maxOverseas: RULES.maxOverseas,
      players: [],
    }
  })
