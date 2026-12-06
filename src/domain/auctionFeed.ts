export type ChatMessageType = 'lot' | 'bid' | 'pass' | 'sold' | 'unsold' | 'chat' | 'system'

export type ChatMessage = {
  id: string
  type: ChatMessageType
  teamId?: string
  playerId?: string
  senderName?: string
  amount?: number
  text?: string
  ts: number
}
