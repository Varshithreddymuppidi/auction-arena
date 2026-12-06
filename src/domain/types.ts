export type PlayerRole = 'Batter' | 'Bowler' | 'All-rounder' | 'WK-Batter' | 'Unknown'
export type TeamStyle = 'aggressive' | 'balanced' | 'value'
export type PurseMode = 'common' | 'individual'
export type AuctionLength = 'quick' | 'standard' | 'full'
export type PurseSettings = { mode: PurseMode; commonPurse: number; teamPurses: Record<string, number>; auctionLength:AuctionLength }
export type AuctionMode = 'mini-2027' | 'scratch'
export type RetainedPriceSettings = { mode:'default' | 'manual'; defaultPrice:number; prices:Record<string, number> }
export type PlayerCategory = 'Capped Indian' | 'Uncapped Indian' | 'Capped Overseas' | 'Uncapped Overseas' | 'Retained squad'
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
  rating?: number
  internationalCaps?: number[] | null
  scoreComponents?: ScoreComponents | null
  statsAsOf?: string | null
  matches?: number
  runs?: number
  wickets?: number
  accent: string
  initials: string
  purchasePrice?: number
  basePriceSource?: 'official-auction-list' | 'custom-retained-start' | 'retained-contract' | 'demo'
  overseas?: boolean
  photoKey?: string
  officialRetentionSalary?: number
  estimatedBasePrice?: number
  estimatedMarketValue?: number
  valuationReason?: string
  franchiseTenureSeasons?: number | null
  franchiseTenureStartYear?: number | null
  franchiseTenureEndYear?: number | null
}
export type ScoreComponents = {
  international: number | null
  domestic: number | null
  ipl: number | null
  form: number | null
  internationalMatches?: number | null
  domesticMatches?: number | null
  iplMatches?: number | null
  formMatches?: number | null
  formAsOf?: string | null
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
  retainedPriceSettings: RetainedPriceSettings
  mode: AuctionMode
}
export type Action =
  | { type: 'SELECT_TEAM'; teamId: string }
  | { type: 'SET_MODE'; mode: AuctionMode }
  | { type: 'CONFIGURE_PURSE'; settings: PurseSettings }
  | { type: 'CONFIGURE_RETAINED_PRICES'; settings: RetainedPriceSettings }
  | { type: 'START' }
  | { type: 'TOGGLE_PAUSE' }
  | { type: 'RESET' }
  | { type: 'BID'; teamId: string }
  | { type: 'PASS' }
  | { type: 'TICK' }
  | { type: 'NEXT_LOT' }
  | { type: 'AI_TURN'; teamId: string }
  | { type: 'CLEAR_ANNOUNCEMENT' }
