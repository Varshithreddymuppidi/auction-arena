import type { SetIntroduction } from './setIntroduction.ts'
import type { ChatMessage } from './auctionFeed.ts'

export type PlayerRole = 'Batter' | 'Bowler' | 'All-rounder' | 'WK-Batter' | 'Unknown'
export type PurseMode = 'common' | 'individual'
export type AuctionLength = 'quick' | 'standard' | 'full'
export type PurseSettings = {
  mode: PurseMode
  commonPurse: number
  teamPurses: Record<string, number>
  auctionLength: AuctionLength
}
export type AuctionMode = 'mini-2027' | 'scratch'
export type RetainedPriceSettings = {
  mode: 'default' | 'manual'
  defaultPrice: number
  prices: Record<string, number>
}
export type ClockPreset = 'fast' | 'standard' | 'relaxed'
export type ClockSettings = {
  preset: ClockPreset
  openSeconds: number
  bidSeconds: number
}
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
  set?: string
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
  purse: number
  remaining: number
  maxOverseas: number
  minSquad: number
  maxSquad: number
  players: Player[]
}

export type Participant = {
  id: string
  name: string
  teamId: string | null
  isHost: boolean
  connected: boolean
  joinedAt: number
}

export type LotResult = { player: Player; soldTo: string | null; price: number }

export type RoomState = {
  roomCode: string
  hostId: string
  participants: Participant[]
  teams: Team[]
  players: Player[]
  phase: 'lobby' | 'live' | 'paused' | 'result' | 'complete'
  introduction?: SetIntroduction
  serverTime?: number
  lotIndex: number
  /** Monotonic in a room, including new auctions after reset. */
  lotId: number
  currentBid: number
  leaderId: string | null
  seconds: number
  maxSeconds: number
  bidHistory: BidEntry[]
  results: LotResult[]
  passedTeamIds: string[]
  announcement: { text: string; type: 'sold' | 'unsold' | 'info' } | null
  hammer: number
  seed: number
  unsoldPlayers: Player[]
  secondChanceStarted: boolean
  purseSettings: PurseSettings
  retainedPriceSettings: RetainedPriceSettings
  clockSettings: ClockSettings
  mode: AuctionMode
  messages: ChatMessage[]
}

export type Action =
  | { type: 'JOIN_PARTICIPANT'; participantId: string; name: string; now?: number }
  | { type: 'SET_PARTICIPANT_CONNECTED'; participantId: string; connected: boolean }
  | { type: 'SET_PARTICIPANT_NAME'; participantId: string; name: string }
  | { type: 'SELECT_TEAM'; participantId: string; teamId: string | null; now?: number }
  | { type: 'SET_MODE'; actorId: string; mode: AuctionMode; now?: number }
  | { type: 'CONFIGURE_PURSE'; actorId: string; settings: PurseSettings }
  | { type: 'CONFIGURE_RETAINED_PRICES'; actorId: string; settings: RetainedPriceSettings }
  | { type: 'CONFIGURE_CLOCK'; actorId: string; settings: ClockSettings }
  | { type: 'START'; actorId: string; now?: number }
  | { type: 'TOGGLE_PAUSE'; actorId: string; now?: number }
  | { type: 'RESET'; actorId: string; now?: number }
  | { type: 'BID'; actorId: string; now?: number }
  | { type: 'PASS'; actorId: string; now?: number }
  | { type: 'CHAT'; actorId: string; text: string; now?: number }
  | { type: 'FINISH_INTRODUCTION'; now?: number }
  | { type: 'TICK'; now?: number }
  | { type: 'NEXT_LOT'; now?: number }
  | { type: 'CLEAR_ANNOUNCEMENT' }

export type ClientMessage =
  | { type: 'CREATE_ROOM'; clientId: string; name: string; clockUpdates?: boolean; auctionMetrics?: boolean }
  | { type: 'JOIN_ROOM'; roomCode: string; clientId: string; name: string; credential?: string; clockUpdates?: boolean; auctionMetrics?: boolean }
  | { type: 'SET_NAME'; name: string }
  | { type: 'LEAVE_ROOM' }
  | { type: 'SELECT_TEAM'; teamId: string | null }
  | { type: 'SET_MODE'; mode: AuctionMode }
  | { type: 'CONFIGURE_PURSE'; settings: PurseSettings }
  | { type: 'CONFIGURE_RETAINED_PRICES'; settings: RetainedPriceSettings }
  | { type: 'CONFIGURE_CLOCK'; settings: ClockSettings }
  | { type: 'START' }
  | { type: 'TOGGLE_PAUSE' }
  | { type: 'RESET' }
  | { type: 'BID'; lotId?: number }
  | { type: 'PASS'; lotId?: number }
  | { type: 'CHAT'; text: string }
  | { type: 'PING' }

export type ServerMessage =
  | { type: 'AUCTION_METRIC'; event: 'auction_started' | 'auction_completed'; participants: number }
  | { type: 'CLOCK'; roomCode: string; lotId: number; seconds: number; serverTime: number }
  | { type: 'PRIVATE_CREDENTIAL'; roomCode: string; participantId: string; role: 'host' | 'participant'; credential: string }
  | { type: 'ROOM_STATE'; state: RoomState }
  | { type: 'ERROR'; code: string; message: string }
  | { type: 'PONG' }
