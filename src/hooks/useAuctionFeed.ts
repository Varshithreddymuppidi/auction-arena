import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { AuctionState, Player } from '../domain/types'
import { auctionFeedStore } from '../domain/auctionFeed'
import type { AuctionFeedStore, ChatMessage } from '../domain/auctionFeed'

type FeedCursor={playerId:string|null;hammer:number;userPassed:boolean;bidIds:Set<string>}
const money=(amount:number)=>'₹'+amount.toFixed(2)+' Cr'

export function useAuctionFeed(state:AuctionState,userTeamId:string,enabled:boolean,store:AuctionFeedStore=auctionFeedStore) {
  const cursor=useRef<FeedCursor|null>(null)
  const sequence=useRef(0)
  const messages=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot)
  const publish=useCallback((message:Omit<ChatMessage,'id'|'ts'>)=>{
    sequence.current+=1
    const now=Date.now()
    store.publish({...message,id:'feed-'+now+'-'+sequence.current,ts:now})
  },[store])
  useEffect(()=>{
    if(!enabled)return
    const current:Player|null=state.phase==='result'?state.results[state.results.length-1]?.player??null:state.players[state.lotIndex]??null
    const previous=cursor.current
    if(!previous){
      if(current)publish({type:'lot',teamId:userTeamId,playerId:current.id,text:'Lot '+String(state.lotIndex+1).padStart(2,'0')+' - '+current.name+' - '+current.category+' - base '+money(current.basePrice)})
      cursor.current={playerId:current?.id??null,hammer:state.hammer,userPassed:state.userPassed,bidIds:new Set(state.bidHistory.map(bid=>state.hammer+'|'+bid.teamId+'|'+bid.at))}
      return
    }
    if(state.phase==='result'&&state.hammer!==previous.hammer){
      const sale=state.results[state.results.length-1]
      if(sale?.soldTo)publish({type:'sold',teamId:sale.soldTo,playerId:sale.player.id,amount:sale.price,text:sale.player.name+' sold for '+money(sale.price)})
      else if(sale)publish({type:'unsold',teamId:state.leaderId??userTeamId,playerId:sale.player.id,text:sale.player.name+' went unsold'})
    }
    if(state.phase!=='result'&&current&&current.id!==previous.playerId){
      publish({type:'lot',teamId:state.leaderId??userTeamId,playerId:current.id,text:'Lot '+String(state.lotIndex+1).padStart(2,'0')+' - '+current.name+' - '+current.category+' - base '+money(current.basePrice)})
    }
    const bidIds=new Set(previous.bidIds)
    for(const bid of state.bidHistory){
      const id=state.hammer+'|'+bid.teamId+'|'+bid.at
      if(bidIds.has(id))continue
      bidIds.add(id)
      publish({type:'bid',teamId:bid.teamId,playerId:current?.id,amount:bid.amount})
    }
    if(state.userPassed&&!previous.userPassed)publish({type:'pass',teamId:userTeamId,playerId:current?.id,text:'You passed'})
    cursor.current={playerId:current?.id??previous.playerId,hammer:state.hammer,userPassed:state.userPassed,bidIds:state.phase==='result'?new Set():bidIds}
  },[enabled,state, userTeamId,publish])
  const sendMessage=useCallback((text:string,senderName:string)=>{
    const trimmed=text.trim()
    if(!trimmed)return
    publish({type:'chat',teamId:userTeamId,senderName,text:trimmed})
  },[publish,userTeamId])
  return {messages,sendMessage}
}
