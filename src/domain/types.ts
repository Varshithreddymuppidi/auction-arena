export type PlayerRole = 'Batter' | 'Bowler' | 'All-rounder' | 'WK-Batter'
export type TeamStyle = 'aggressive' | 'balanced' | 'value'
export type PurseMode = 'common' | 'individual'
export type PurseSettings = { mode: PurseMode; commonPurse: number; teamPurses: Record<string, number> }
export type PlayerCategory = 'Capped Indian' | 'Uncapped Indian' | 'Capped Overseas' | 'Uncapped Overseas'
export type Player = {
  id: string
  espnId?: string
  name: string
  country: string
  countryCode: string
  category: PlayerCategory
  role: PlayerRole
  batting: string
  bowling: string
  basePrice: number
  rating: number
  matches: number
  runs: number
  wickets: number
  accent: string
  initials: string
  purchasePrice?: number
}
export type BidEntry = { teamId: string; amount: number; at: number }
export type Team = {
  id: string
  name: string
  short: string
  city: string
  primaryColor: string
  secondaryColor: string
  logoPath: string
  purse: number
  remaining: number
  maxOverseas: number
  minSquad: number
  maxSquad: number
  players: Player[]
  isUser: boolean
  style: TeamStyle
}
export type LotResult = { player: Player; soldTo: string | null; price: number }
export type AuctionState = {
  teams: Team[]
  players: Player[]
  phase: 'lobby' | 'live' | 'paused' | 'result' | 'complete'
  lotIndex: number
  currentBid: number
  leaderId: string | null
  seconds: number
  maxSeconds: number
  bidHistory: BidEntry[]
  results: LotResult[]
  userPassed: boolean
  announcement: { text: string; type: 'sold' | 'unsold' | 'info' } | null
  hammer: number
  ai: Record<string, number>
  seed: number
  unsoldPlayers: Player[]
  secondChanceStarted: boolean
  purseSettings: PurseSettings
}
export type Action =
  | { type: 'SELECT_TEAM'; teamId: string }
  | { type: 'CONFIGURE_PURSE'; settings: PurseSettings }
  | { type: 'START' }
  | { type: 'TOGGLE_PAUSE' }
  | { type: 'RESET' }
  | { type: 'BID'; teamId: string }
  | { type: 'PASS' }
  | { type: 'TICK' }
  | { type: 'NEXT_LOT' }
  | { type: 'AI_TURN'; teamId: string }
  | { type: 'CLEAR_ANNOUNCEMENT' }
