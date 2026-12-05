import type { PurseSettings, Team } from '../domain/types'

export const RULES = {
  purse: 120,
  minSquad: 18,
  maxSquad: 25,
  maxOverseas: 8,
  minPrice: 0.2,
  openSeconds: 12,
  bidSeconds: 9,
} as const

type TeamSeed = Pick<Team, 'id' | 'name' | 'short' | 'city' | 'primaryColor' | 'secondaryColor' | 'style'>

const franchises: TeamSeed[] = [
  { id:'csk', name:'Chennai Super Kings', short:'CSK', city:'CHENNAI', primaryColor:'#f9cd05', secondaryColor:'#0081e9', style:'balanced' },
  { id:'mi', name:'Mumbai Indians', short:'MI', city:'MUMBAI', primaryColor:'#004ba0', secondaryColor:'#d1ab3e', style:'aggressive' },
  { id:'rcb', name:'Royal Challengers Bengaluru', short:'RCB', city:'BENGALURU', primaryColor:'#ec1c24', secondaryColor:'#171717', style:'aggressive' },
  { id:'kkr', name:'Kolkata Knight Riders', short:'KKR', city:'KOLKATA', primaryColor:'#3a225d', secondaryColor:'#b3a123', style:'balanced' },
  { id:'srh', name:'Sunrisers Hyderabad', short:'SRH', city:'HYDERABAD', primaryColor:'#f26522', secondaryColor:'#171717', style:'aggressive' },
  { id:'dc', name:'Delhi Capitals', short:'DC', city:'DELHI', primaryColor:'#17479e', secondaryColor:'#ef1b23', style:'balanced' },
  { id:'pbks', name:'Punjab Kings', short:'PBKS', city:'MOHALI', primaryColor:'#ed1b24', secondaryColor:'#a7a9ac', style:'value' },
  { id:'rr', name:'Rajasthan Royals', short:'RR', city:'JAIPUR', primaryColor:'#ea1a85', secondaryColor:'#254aa5', style:'value' },
  { id:'gt', name:'Gujarat Titans', short:'GT', city:'AHMEDABAD', primaryColor:'#1b2133', secondaryColor:'#b5a36a', style:'balanced' },
  { id:'lsg', name:'Lucknow Super Giants', short:'LSG', city:'LUCKNOW', primaryColor:'#a72056', secondaryColor:'#00aeef', style:'value' },
]

export const DEFAULT_PURSE_SETTINGS: PurseSettings = {
  mode:'common',
  commonPurse:RULES.purse,
  teamPurses:Object.fromEntries(franchises.map(team => [team.id, RULES.purse])),
  auctionLength:'full',
}

export const createTeams = (userTeamId = 'csk', settings: PurseSettings = DEFAULT_PURSE_SETTINGS): Team[] => franchises.map(team => ({
  ...team,
  logoPath:`/logos/${team.short}.svg`,
  purse:settings.mode === 'common' ? settings.commonPurse : settings.teamPurses[team.id] ?? settings.commonPurse,
  remaining:settings.mode === 'common' ? settings.commonPurse : settings.teamPurses[team.id] ?? settings.commonPurse,
  minSquad:RULES.minSquad,
  maxSquad:RULES.maxSquad,
  maxOverseas:RULES.maxOverseas,
  players:[],
  isUser:team.id === userTeamId,
}))
