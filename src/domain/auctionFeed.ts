export type ChatMessageType='lot'|'bid'|'pass'|'sold'|'unsold'|'chat'
export type ChatMessage={id:string;type:ChatMessageType;teamId?:string;playerId?:string;senderName?:string;amount?:number;text?:string;ts:number}

export interface AuctionFeedStore {
  getSnapshot:()=>ChatMessage[]
  subscribe:(listener:()=>void)=>()=>void
  publish:(message:ChatMessage)=>void
}

export function createAuctionFeedStore():AuctionFeedStore {
  let messages:ChatMessage[]=[]
  const listeners=new Set<()=>void>()
  return {
    getSnapshot:()=>messages,
    subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener)},
    publish(message){messages=[...messages,message].slice(-300);listeners.forEach(listener=>listener())},
  }
}

export const auctionFeedStore=createAuctionFeedStore()
