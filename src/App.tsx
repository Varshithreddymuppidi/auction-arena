import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, BarChart3, Check, Clock3, Crown, Gavel, Pause, Play, RotateCcw, Shield, Trophy, Users, X } from 'lucide-react'
import { canUserBid, getAuctionAnalytics, getCallout, getCurrentPlayer, getTeam, getUserTeam, isOverseasPlayer, nextBidAmount, playerScore, simulateSeason } from './domain/auction'
import { RULES } from './data/teams'
import { players as allPlayers } from './data/players'
import { getEstimatedRetainedBasePrice, IPL_2027, MINIMUM_SCRATCH_PURSE, RETAINED_PRICE_FLOOR } from './data/ipl2027'
import photoManifest from './data/photos.json'
import rejectedPhotos from './data/photos.rejected.json'
import { useAuction } from './hooks/useAuction'
import { useAuctionFeed } from './hooks/useAuctionFeed'
import type { ChatMessage } from './domain/auctionFeed'
import type { Action, AuctionMode, Player, PurseSettings, RetainedPriceSettings, Team } from './domain/types'

type Screen = 'title' | 'mode' | 'rules' | 'team' | 'auction' | 'credits'
type PhotoAttribution = { file:string; author:string; licence:string; licenceUrl:string; sourceUrl:string }
const playerPhotos=photoManifest as Record<string,PhotoAttribution|null>
const rejectedPhotoIds=new Set(rejectedPhotos as string[])
const money = (n:number) => `\u20B9${n.toFixed(n % 1 ? 2 : 0)} Cr`
const moneyExact = (n:number) => `\u20B9${n.toFixed(2)} Cr`
const roleShort = (role:string) => ({ Batter:'BAT', Bowler:'BOWL', 'All-rounder':'AR', 'WK-Batter':'WK', Unknown:'PLAYER' }[role] ?? role)
const categoryClass = (category:string) => category.toLowerCase().replace(/ /g, '-')
const categoryColour = (category:string) => ({'Capped Indian':'#c04a36','Uncapped Indian':'#218362','Capped Overseas':'#7d4dac','Uncapped Overseas':'#bd6a1d','Retained squad':'#9a773d'}[category] ?? '#9a773d')

function TeamBadge({team,size='normal'}:{team:Team;size?:'normal'|'small'|'large'}) {
  return <span className={`team-logo ${size}`} style={{'--team':team.primaryColor,'--team-secondary':team.secondaryColor} as React.CSSProperties}>
    <b>{team.short}</b><img src={team.logoPath} alt={`${team.name} logo`} onError={event=>{event.currentTarget.hidden=true}}/>
  </span>
}

function PlayerFlag({player}:{player:Player}) {
  return player.countryCode==='wi'
    ? <span className="wi-badge" aria-label="West Indies">WI</span>
    : player.countryCode==='xx'
      ? <span className="country-unknown" aria-label="Nationality not listed">INTL</span>
    : <span className={`fi fi-${player.countryCode} player-flag`} role="img" aria-label={`${player.country} flag`}/>
}

function getPlayerPhotoSources(player:Player) {
  if(rejectedPhotoIds.has(player.id)||Boolean(player.photoKey&&rejectedPhotoIds.has(player.photoKey))) return {attribution:null,sources:[] as string[]}
  const attribution=playerPhotos[player.id]??playerPhotos[player.photoKey??'']??null
  const local=['jpg','jpeg','png','webp'].map(extension=>`/players/${player.id}.${extension}`)
  return {attribution,sources:[...new Set([...local,...(attribution?[attribution.file]:[])]) ]}
}

function PlayerPhoto({player,large=false,teamColor}:{player:Player;large?:boolean;teamColor:string}) {
  const {attribution,sources}=getPlayerPhotoSources(player)
  const [sourceIndex,setSourceIndex]=useState(0)
  const [loaded,setLoaded]=useState(false)
  useEffect(()=>{setSourceIndex(0);setLoaded(false)},[player.id,attribution?.file])
  const source=sources[sourceIndex]
  return <div className={`player-photo-stack ${large?'player-photo-stack-large':''}`}>
    <div className={`player-photo ${large?'player-photo-large':''} ${loaded?'photo-loaded':''}`} style={{'--photo-team':teamColor,'--photo-category':categoryColour(player.category)} as React.CSSProperties}>
      <div className="photo-fallback"><strong>{player.initials}</strong><span className="photo-fallback-country"><PlayerFlag player={player}/>{player.country}</span><small>{player.category}</small></div>
      {source&&<img src={source} alt={`Portrait of ${player.name}`} loading="eager" onLoad={()=>setLoaded(true)} onError={()=>{setLoaded(false);setSourceIndex(index=>Math.min(index+1,sources.length))}}/>}
    </div>
    {loaded&&attribution&&<span className="photo-credit">Photo: {attribution.author}, {attribution.licence}</span>}
  </div>
}

function SquadPanel({team}:{team:Team}) {
  const [sort,setSort]=useState<'price'|'role'>('price')
  const roles = ['WK-Batter','Batter','Bowler','All-rounder']
  const counts = roles.map(role=>team.players.filter(p=>p.role===role).length)
  const overseasCount=team.players.filter(isOverseasPlayer).length
  const players=team.players.slice().sort((a,b)=>sort==='price'?(b.purchasePrice??0)-(a.purchasePrice??0):roleShort(a.role).localeCompare(roleShort(b.role))||(b.purchasePrice??0)-(a.purchasePrice??0))
  const spent=team.players.reduce((total,p)=>total+(p.purchasePrice??0),0)
  return <section className="panel squad-panel">
    <div className="squad-drawer-heading"><TeamBadge team={team} size="large"/><div><span>{team.name}</span><h2>{team.short} squad</h2></div></div>
    <div className="squad-totals"><span>Purse left <b>{moneyExact(team.remaining)}</b></span><span>Money spent <b>{moneyExact(spent)}</b></span><span>Overseas <b>{overseasCount}/{team.maxOverseas}</b></span><span>Slots to 18 <b>{Math.max(0,team.minSquad-team.players.length)}</b></span></div>
    <div className="role-grid">{roles.map((role,i)=><div className="role-cell" key={role}><span>{roleShort(role)}</span><b>{counts[i]}</b></div>)}</div>
    <label className="squad-sort">Sort players <select value={sort} onChange={event=>setSort(event.target.value as 'price'|'role')}><option value="price">Price paid</option><option value="role">Role</option></select></label>
    <div className="squad-list">{players.length?players.map(p=><article className="squad-player squad-drawer-player" key={p.id}><PlayerPhoto player={p} teamColor={team.primaryColor}/><div className="squad-player-copy"><b>{p.name}</b><small><PlayerFlag player={p}/> {p.country} | {p.role} | {p.category}</small></div><strong>{p.basePriceSource==='retained-contract'&&<small>Retained</small>}{moneyExact(p.purchasePrice??p.basePrice)}</strong></article>):<div className="empty-squad"><Shield size={18}/><span>No players signed yet.</span></div>}</div>
  </section>
}

function TeamBoardRow({team,leader,disabled,onSelect}:{team:Team;leader:boolean;disabled:boolean;onSelect:()=>void}) {
  const overseas=team.players.filter(isOverseasPlayer).length
  const roles:[string,string][]=[['WK-Batter','WK'],['Bowler','Bowl'],['All-rounder','AR'],['Batter','Bat']]
  const needs=team.players.length>=5?roles.filter(([role])=>!team.players.some(player=>player.role===role)).map(([,short])=>short):[]
  const purseRatio=team.purse>0?Math.max(0,Math.min(1,team.remaining/team.purse)):0
  return <button type="button" className={`team-board-row ${team.isUser?'is-user':''} ${leader?'is-leading':''} ${disabled?'cannot-bid':''}`} style={{'--team':team.primaryColor} as React.CSSProperties} onClick={onSelect} aria-label={`Open ${team.name} squad. ${moneyExact(team.remaining)} purse left`}>
    <span className="team-board-head"><TeamBadge team={team} size="small"/><b>{team.short}</b><strong>{moneyExact(team.remaining)}</strong></span>
    <span className="team-purse-track"><i style={{width:`${purseRatio*100}%`}}/></span>
    <span className="team-board-meta">{team.players.length}/{team.maxSquad} players | {overseas}/{team.maxOverseas} overseas</span>
    <span className="team-needs">{needs.map(need=><small key={need}>{need}</small>)}</span>
  </button>
}

function SquadDrawer({team,onClose}:{team:Team;onClose:()=>void}) {
  return <><button type="button" className="drawer-scrim" onClick={onClose} aria-label="Close team squad"/><aside className="team-squad-drawer" aria-label={`${team.name} squad`}><button className="overlay-close" type="button" onClick={onClose}><X size={18}/> Close</button><SquadPanel key={team.id} team={team}/></aside></>
}

type SaleFilters={team:string;role:string;category:string;overseas:'all'|'overseas'|'domestic'}
function AllSquadsOverlay({teams,results,activeTab,setActiveTab,selectedTeam,setSelectedTeam,onClose}:{teams:Team[];results:ReturnType<typeof useAuction>['state']['results'];activeTab:'squads'|'sold';setActiveTab:(tab:'squads'|'sold')=>void;selectedTeam:string;setSelectedTeam:(team:string)=>void;onClose:()=>void}) {
  const [filters,setFilters]=useState<SaleFilters>({team:'all',role:'all',category:'all',overseas:'all'})
  const sales=results.filter(result=>result.soldTo).slice().reverse()
  const highest=sales.reduce<number>((max,result)=>Math.max(max,result.price),0)
  const filtered=sales.filter(result=>{
    const player=result.player
    return (filters.team==='all'||result.soldTo===filters.team)&&(filters.role==='all'||player.role===filters.role)&&(filters.category==='all'||player.category===filters.category)&&(filters.overseas==='all'||(filters.overseas==='overseas')===isOverseasPlayer(player))
  })
  const setName=(player:Player)=>(player as Player&{set?:string}).set??'Set not listed'
  return <div className="all-squads-overlay" role="dialog" aria-modal="true" aria-label="All squads and sold log"><header className="overlay-header"><div><span className="eyebrow">Auction overview</span><h2>All squads</h2></div><button className="overlay-close" type="button" onClick={onClose}><X size={18}/> Close</button></header>
    <nav className="overlay-tabs" aria-label="Auction overview tabs"><button type="button" className={activeTab==='squads'?'active':''} onClick={()=>setActiveTab('squads')}>Squads</button><button type="button" className={activeTab==='sold'?'active':''} onClick={()=>setActiveTab('sold')}>Sold log ({sales.length})</button></nav>
    {activeTab==='squads'?<><nav className="squad-team-tabs" aria-label="Choose franchise">{teams.map(team=><button type="button" key={team.id} className={selectedTeam===team.id?'active':''} style={{'--team':team.primaryColor} as React.CSSProperties} onClick={()=>setSelectedTeam(team.id)}><TeamBadge team={team} size="small"/>{team.short}</button>)}</nav><div className="all-squads-roster">{teams.filter(team=>team.id===selectedTeam).map(team=><SquadPanel key={team.id} team={team}/>)}</div></>:<>
      <div className="sold-log-filters"><label>Team<select value={filters.team} onChange={event=>setFilters(current=>({...current,team:event.target.value}))}><option value="all">All teams</option>{teams.map(team=><option key={team.id} value={team.id}>{team.short}</option>)}</select></label><label>Role<select value={filters.role} onChange={event=>setFilters(current=>({...current,role:event.target.value}))}><option value="all">All roles</option>{['Batter','Bowler','All-rounder','WK-Batter','Unknown'].map(role=><option key={role}>{role}</option>)}</select></label><label>Category<select value={filters.category} onChange={event=>setFilters(current=>({...current,category:event.target.value}))}><option value="all">All categories</option>{['Capped Indian','Uncapped Indian','Capped Overseas','Uncapped Overseas','Retained squad'].map(category=><option key={category}>{category}</option>)}</select></label><label>Player<select value={filters.overseas} onChange={event=>setFilters(current=>({...current,overseas:event.target.value as SaleFilters['overseas']}))}><option value="all">All players</option><option value="overseas">Overseas</option><option value="domestic">Domestic</option></select></label></div>
      <div className="sold-log-list">{filtered.length?filtered.map((sale,index)=>{const team=teams.find(candidate=>candidate.id===sale.soldTo);if(!team)return null;const isHighest=sale.price===highest;return <article key={`${sale.player.id}-${index}`} className={`sold-log-row ${isHighest?'most-expensive':''}`}><PlayerPhoto player={sale.player} teamColor={team.primaryColor}/><div><b>{sale.player.name}</b><span><PlayerFlag player={sale.player}/> {sale.player.country} | {sale.player.role} | {sale.player.category}</span><small>{setName(sale.player)}</small></div><TeamBadge team={team} size="small"/><strong>{moneyExact(sale.price)}{isHighest&&<small>Highest sale</small>}</strong></article>}):<p className="sold-log-empty">No sales match these filters.</p>}</div>
    </>}
  </div>
}

function StickyBidBar({price,seconds,callout,clockPercent,leaderColor,canBid,onBid,onPass,canPass}:{price:number;seconds:number;callout:string|null;clockPercent:number;leaderColor:string;canBid:boolean;onBid:()=>void;onPass:()=>void;canPass:boolean}) {
  return <div className="sticky-bid-bar" style={{'--auction-color':leaderColor} as React.CSSProperties}><div className="sticky-bid-info"><strong>{moneyExact(price)}</strong><span>{seconds}s | {callout}</span><i className={seconds<5?'urgent':''} style={{width:`${clockPercent}%`}}/></div><button type="button" disabled={!canBid} onClick={onBid}>Bid</button><button type="button" className="pass-action" disabled={!canPass} onClick={onPass}>Pass</button></div>
}

function AuctionChat({messages,teams,players,onSend,solo}:{messages:ChatMessage[];teams:Team[];players:Map<string,Player>;onSend:(text:string,senderName:string)=>void;solo:boolean}) {
  const [tab,setTab]=useState<'all'|'bids'|'sales'|'chat'>('all')
  const [draft,setDraft]=useState('')
  const [showJump,setShowJump]=useState(false)
  const listRef=useRef<HTMLDivElement>(null)
  const atLatest=useRef(true)
  const visible=messages.filter(message=>tab==='all'||(tab==='bids'?message.type==='bid':tab==='sales'?message.type==='sold'||message.type==='unsold':message.type==='chat'))
  useEffect(()=>{
    const list=listRef.current
    if(!list)return
    if(atLatest.current){list.scrollTop=list.scrollHeight;setShowJump(false)}
    else setShowJump(true)
  },[messages,tab])
  const send=(event:React.FormEvent)=>{
    event.preventDefault()
    if(solo||!draft.trim())return
    onSend(draft,'You')
    setDraft('')
    atLatest.current=true
  }
  return <section className="auction-chat" aria-label="Auction room chat">
    <header className="auction-chat-header"><div><h2>Room chat</h2><span>{solo?'Chat opens when friends join your room':'Live auction feed'}</span></div><nav aria-label="Chat filters">{(['all','bids','sales','chat'] as const).map(value=><button type="button" key={value} className={tab===value?'active':''} onClick={()=>setTab(value)}>{value==='all'?'All':value==='bids'?'Bids':value==='sales'?'Sales':'Chat'}</button>)}</nav></header>
    <div className="chat-feed-list" ref={listRef} aria-live="polite" onScroll={event=>{const element=event.currentTarget;const latest=element.scrollHeight-element.scrollTop-element.clientHeight<48;atLatest.current=latest;setShowJump(!latest)}}>
      {visible.map(message=>{
        const team=teams.find(candidate=>candidate.id===message.teamId)
        const player=message.playerId?players.get(message.playerId):undefined
        const label=message.type==='lot'?message.text??'Lot opened':message.type==='bid'?(team?.short??'Team')+' bid '+moneyExact(message.amount??0):message.type==='pass'?message.text??'You passed':message.type==='sold'?(player?.name??'Player')+' sold to '+(team?.short??'team')+' for '+moneyExact(message.amount??0):message.type==='unsold'?(player?.name??'Player')+' went unsold':message.text??''
        return <article className={'chat-message chat-'+message.type+(message.type==='sold'?' sale-highlight':'')} key={message.id} style={{'--team':team?.primaryColor??'#74736d'} as React.CSSProperties}>
          <span className="chat-badge">{team&&<TeamBadge team={team} size="small"/>}{!team&&<span className="chat-system-mark">A</span>}</span>
          {player&&(message.type==='sold'||message.type==='unsold')&&<PlayerPhoto player={player} teamColor={team?.primaryColor??'#74736d'}/>}
          <div className="chat-message-copy">{message.type==='chat'&&<b>{message.senderName??team?.short??'Room'}</b>}<span>{label}</span></div>
          <time dateTime={new Date(message.ts).toISOString()}>{new Date(message.ts).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time>
        </article>
      })}
      {!visible.length&&<p className="chat-empty">No messages in this tab yet.</p>}
    </div>
    {showJump&&<button type="button" className="chat-jump-latest" onClick={()=>{if(listRef.current)listRef.current.scrollTop=listRef.current.scrollHeight;atLatest.current=true;setShowJump(false)}}>Jump to latest</button>}
    <form className="chat-composer" onSubmit={send}><input aria-label="Message the room" placeholder="Message the room" value={draft} disabled={solo} onChange={event=>setDraft(event.target.value)}/><button type="submit" disabled={solo||!draft.trim()}>Send</button></form>
  </section>
}

function RetainedPriceInput({id,label,value,onCommit}:{id:string;label:string;value:number;onCommit:(value:number)=>void}) {
  const [draft,setDraft]=useState(String(value))
  useEffect(()=>setDraft(String(value)),[value])
  return <label className="retained-price-input" htmlFor={id}><span>{label}</span><div><b>₹</b><input id={id} type="number" min={RETAINED_PRICE_FLOOR} max={2} step={0.05} value={draft} onChange={event=>setDraft(event.target.value)} onBlur={()=>{const amount=Number(draft);if(Number.isFinite(amount)&&amount>=RETAINED_PRICE_FLOOR&&amount<=2)onCommit(Math.round(amount*100)/100);else setDraft(String(value))}}/><small>Cr</small></div></label>
}

function RetainedPricingPanel({settings,dispatch}:{settings:RetainedPriceSettings;dispatch:(action:Action)=>void}) {
  const [filter,setFilter]=useState('')
  const commit=(next:RetainedPriceSettings)=>dispatch({type:'CONFIGURE_RETAINED_PRICES',settings:next})
  const filtered=IPL_2027.retainedPlayers.filter(player=>player.name.toLowerCase().includes(filter.trim().toLowerCase()))
  return <section className="retained-pricing-card">
    <div className="purse-settings-heading"><span className="eyebrow">184 RETAINED PLAYERS · SCRATCH MODE</span><h3>Estimated starting prices</h3><p>Each retained player has an individual estimated base price. The configurable floor is ₹0.75 Cr; optional manual prices can adjust individual estimates.</p></div>
    <div className="purse-mode" role="group" aria-label="Retained player price mode"><button type="button" className={settings.mode==='default'?'active':''} aria-pressed={settings.mode==='default'} onClick={()=>commit({...settings,mode:'default'})}>PLAYER ESTIMATES</button><button type="button" className={settings.mode==='manual'?'active':''} aria-pressed={settings.mode==='manual'} onClick={()=>commit({...settings,mode:'manual'})}>MANUAL ADJUSTMENTS</button></div>
    <RetainedPriceInput id="retained-default-price" label="Minimum starting-price floor" value={settings.defaultPrice} onCommit={value=>commit({...settings,defaultPrice:value})}/>
    {settings.mode==='manual'&&<><label className="retained-search"><span>FIND A RETAINED PLAYER</span><input type="search" value={filter} onChange={event=>setFilter(event.target.value)} placeholder="Search all 184 retained players"/></label><div className="retained-manual-list">{filtered.map(player=><RetainedPriceInput key={player.id} id={`retained-price-${player.id}`} label={`${IPL_2027.franchises.find(franchise=>franchise.id===player.teamId)?.short} · ${player.name}`} value={settings.prices[player.id]??getEstimatedRetainedBasePrice(player.id)} onCommit={value=>commit({...settings,prices:{...settings.prices,[player.id]:value}})}/>)}</div></>}
    <div className="purse-config-note">Scratch-mode retained-player estimates range from ₹0.75 Cr to ₹2 Cr. Official retention salaries remain contract values and are not used as base prices.</div>
  </section>
}

function PurseInput({id,label,value,onCommit}:{id:string;label:string;value:number;onCommit:(value:number)=>void}) {
  const [draft,setDraft]=useState(String(value))
  useEffect(()=>setDraft(String(value)),[value])
  return <label className="purse-input" htmlFor={id}><span>{label}</span><div><b>₹</b><input id={id} type="number" min={MINIMUM_SCRATCH_PURSE} max={180} step={5} value={draft} onChange={event=>setDraft(event.target.value)} onBlur={()=>{const amount=Number(draft);if(Number.isFinite(amount)&&amount>=MINIMUM_SCRATCH_PURSE&&amount<=180)onCommit(Math.max(100,Math.min(180,Math.round(amount/5)*5)));else setDraft(String(value))}}/><small>Cr</small></div></label>
}

function PurseSettingsPanel({settings,teams,dispatch}:{settings:PurseSettings;teams:Team[];dispatch:(action:Action)=>void}) {
  const commit=(next:PurseSettings)=>dispatch({type:'CONFIGURE_PURSE',settings:next})
  const lengthOptions=[['quick','Quick','About 100 lots'],['standard','Standard','About 200 lots'],['full','Full pool','All 466 players']] as const
  return <section className="purse-settings-card">
    <div className="purse-settings-heading"><span className="eyebrow">FRANCHISE FINANCE</span><h3>Set the purse</h3><p>Every bid and AI decision uses these limits.</p></div>
    <div className="purse-mode" role="group" aria-label="Purse configuration mode">
      <button type="button" className={settings.mode==='common'?'active':''} aria-pressed={settings.mode==='common'} onClick={()=>commit({...settings,mode:'common'})}>COMMON PURSE</button>
      <button type="button" className={settings.mode==='individual'?'active':''} aria-pressed={settings.mode==='individual'} onClick={()=>commit({...settings,mode:'individual'})}>INDIVIDUAL PURSES</button>
    </div>
    {settings.mode==='common'&&<><div className="purse-presets" aria-label="Common purse presets">{[100,120,140,160,180].map(amount=><button type="button" key={amount} className={settings.commonPurse===amount?'active':''} aria-pressed={settings.commonPurse===amount} onClick={()=>commit({...settings,mode:'common',commonPurse:amount})}>₹{amount} Cr</button>)}</div><label className="purse-slider" htmlFor="common-purse-slider"><span>Common purse <b>{money(settings.commonPurse)}</b></span><input id="common-purse-slider" type="range" min="100" max="180" step="5" value={settings.commonPurse} onChange={event=>commit({...settings,mode:'common',commonPurse:Number(event.target.value)})}/></label></>}
    {settings.mode==='common'
      ? <PurseInput id="common-purse" label="Each franchise" value={settings.commonPurse} onCommit={value=>commit({...settings,commonPurse:value})}/>
      : <div className="individual-purses">{teams.map(team=><PurseInput key={team.id} id={`purse-${team.id}`} label={`${team.short} · ${team.city}`} value={settings.teamPurses[team.id]??settings.commonPurse} onCommit={value=>commit({...settings,teamPurses:{...settings.teamPurses,[team.id]:value}})}/>)}</div>}
    <section className="auction-length-settings"><div><h4>Auction length</h4><p>Choose how many players enter the scratch pool.</p></div><div className="auction-length-options">{lengthOptions.map(([value,label,detail])=><button type="button" key={value} className={settings.auctionLength===value?'active':''} aria-pressed={settings.auctionLength===value} onClick={()=>commit({...settings,auctionLength:value})}><b>{label}</b><span>{detail}</span></button>)}</div></section>
    <div className="purse-config-note">Purses range from ₹100 Cr to ₹180 Cr. Mini-auction purses stay fixed to the official franchise figures.</div>
  </section>
}

function AuctionFinalReport({state,onReplay}:{state:ReturnType<typeof useAuction>['state'];onReplay:()=>void}) {
  const analytics=getAuctionAnalytics(state)
  const leader=analytics.teams.find(report=>report.averageRating!==null)
  const [season,setSeason]=useState<ReturnType<typeof simulateSeason>|null>(null)
  return <section className="final-report">
    {leader&&<section className="winner-reasons"><h3>{leader.team.short} leads on best-XI rating</h3><p>{leader.reasons.join(' · ')}</p><div>{leader.bestXI.map(player=><span key={player.id}>{player.name} <small>{playerScore(player)}</small></span>)}</div></section>}
    <section className="season-simulation"><button type="button" className="secondary-button" disabled={analytics.teams.filter(report=>report.averageRating!==null).length<2} onClick={()=>setSeason(simulateSeason(analytics.teams))}>Simulate season</button><span>14-match league · top four qualify · logistic win model · 1,000 seeded seasons</span>{season&&<div>{season.sort((a,b)=>b.championRate-a.championRate).map(result=><span key={result.teamId}>{state.teams.find(team=>team.id===result.teamId)?.short}: {Math.round(result.championRate*100)}% title probability</span>)}</div>}</section>
    <div className="final-report-heading"><div><span className="eyebrow"><BarChart3 size={13}/> THE AUCTION BOOK IS CLOSED</span><h2>THE SQUADS ARE <em>SET.</em></h2><p>{analytics.incompleteSquads?`${analytics.incompleteSquads} franchises finished below the ${RULES.minSquad}-player minimum because the current pool contains only ${state.players.length} players.`:'Every franchise met the minimum squad size.'}</p></div><button className="primary-button" onClick={onReplay}><RotateCcw size={15}/> NEW AUCTION</button></div>
    <div className="analytics-tiles"><article><span>LOTS SOLD</span><b>{analytics.soldCount}<small> / {state.results.length}</small></b></article><article><span>LEAGUE SPEND</span><b>{money(analytics.totalSpend)}</b></article><article><span>TOP SALE</span><b>{analytics.highestSale?money(analytics.highestSale.price):'—'}</b><small>{analytics.highestSale?.player.name??'No players sold'}</small></article><article><span>TOP RATED SQUAD</span><b>{leader?.team.short??'—'}</b><small>{leader?`${leader.averageRating} avg rating · ${leader.team.players.length} players`:''}</small></article></div>
    <div className="final-team-grid">{analytics.teams.map((report,index)=><article key={report.team.id} className="final-team-card" style={{'--team':report.team.primaryColor,'--team-secondary':report.team.secondaryColor} as React.CSSProperties}><header><span className="final-rank">{String(index+1).padStart(2,'0')}</span><TeamBadge team={report.team} size="small"/><div><b>{report.team.name}</b><small>{report.squadComplete?'MINIMUM MET':`SHORT ${report.team.minSquad-report.team.players.length} PLAYER${report.team.minSquad-report.team.players.length===1?'':'S'}`}</small></div><strong>{report.averageRating}<small> AVG</small></strong></header><div className="final-team-stats"><span>{report.team.players.length}/{report.team.maxSquad} players</span><span>{report.overseasCount}/{report.team.maxOverseas} overseas</span><span>{money(report.spend)} spent</span><span>{money(report.team.remaining)} left</span></div><div className="final-roster">{report.team.players.length?report.team.players.map(player=><div key={player.id}><span>{player.initials}</span><b>{player.name}</b><small>{money(player.purchasePrice??0)}</small></div>):<p>No players acquired.</p>}</div></article>)}</div>
  </section>
}

function CreditsPage({onBack}:{onBack:()=>void}) {
const listed=[...new Map([...allPlayers,...IPL_2027.auctionPlayers,...IPL_2027.retainedPlayers.map(player=>({...player,category:'Retained squad'}))].flatMap(player=>{const key=playerPhotos[player.id]?player.id:'photoKey' in player&&typeof player.photoKey==='string'?player.photoKey:'';const photo=playerPhotos[key];return photo&&!rejectedPhotoIds.has(key)?[[photo.file,{player,photo}] as const]:[]})).values()]
  return <main className="entry-screen credits-screen">
    <header className="rules-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17}/> BACK</button><span className="entry-brand-mini"><Gavel size={17}/> AUCTION ARENA</span><span className="step-label">PHOTO <i/> CREDITS</span></header>
    <div className="rules-heading"><span className="entry-kicker">OPEN LICENSE ATTRIBUTION</span><h1>PHOTO<br/><em>CREDITS.</em></h1><p>{listed.length} portraits are included. Each photo lists its author and licence.</p></div>
    {listed.length?<div className="credits-grid">{listed.map(({player,photo})=><article className="credit-card" key={player.id}><img src={photo.file} alt={`Portrait of ${player.name}`}/><div className="credit-copy"><span className={`category-chip ${categoryClass(player.category)}`}>{player.category}</span><h2>{player.name}</h2><p>Photo: {photo.author}</p><a href={photo.licenceUrl} target="_blank" rel="noreferrer">{photo.licence}</a><a href={photo.sourceUrl} target="_blank" rel="noreferrer">View photo source ↗</a></div></article>)}</div>:<div className="credits-empty">No portraits are currently included.</div>}
    <footer className="entry-footer"><span>{listed.length} PHOTOS CREDITED</span><span>UNAVAILABLE OR UNAPPROVED IMAGES ARE NOT USED</span></footer>
  </main>
}

function ModeSelectionPage({teams,purseSettings,selectedMode,onSelect,onBack,onContinue}:{teams:Team[];purseSettings:PurseSettings;selectedMode:AuctionMode|null;onSelect:(mode:AuctionMode)=>void;onBack:()=>void;onContinue:()=>void}) {
  const scratchPurse=purseSettings.mode==='common'?money(purseSettings.commonPurse):'INDIVIDUAL'
  const scratchCount=purseSettings.auctionLength==='quick'?100:purseSettings.auctionLength==='standard'?200:466
  return <main className="entry-screen mode-screen">
    <header className="rules-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17}/> BACK</button><span className="entry-brand-mini"><Gavel size={17}/> AUCTION ARENA</span><span className="step-label">01 <i/> 02 <i/> 03</span></header>
    <div className="rules-heading mode-heading"><span className="entry-kicker">CHOOSE YOUR AUCTION NIGHT</span><h1>HOW WILL YOU <em>PLAY?</em></h1><p>Pick an official 2027 mini auction or build a brand-new league from the complete player database.</p></div>
    <div className="mode-choice-grid">
      <button type="button" className={`mode-choice mini-choice ${selectedMode==='mini-2027'?'selected':''}`} onClick={()=>onSelect('mini-2027')} aria-pressed={selectedMode==='mini-2027'}>
        <span className="mode-selected-mark" aria-hidden="true"><Check size={16}/></span>
        <div className="mode-art mini-art"><span className="mode-art-kicker">TATA IPL · 2027</span><strong>THE MINI<br/><em>AUCTION.</em></strong><div className="mini-art-hammer"><Gavel size={60}/></div><span className="mode-art-date">GOA · 16 DECEMBER</span></div>
        <div className="mode-card-body"><div className="mode-card-title"><span className="mode-tag official-tag">OFFICIAL PLAYER LIST</span><h2>Mini Auction 2027</h2><p>Retained cores stay with their franchises. Bid only on the officially listed players.</p></div>
          <div className="mode-counts"><div><b>282</b><span>AUCTION LISTED</span></div><i/><div><b>184</b><span>RETAINED</span></div><i/><div><b>466</b><span>DATABASE</span></div></div>
          <div className="official-franchise-table"><div className="official-table-head"><span>FRANCHISE</span><span>AVAILABLE PURSE</span><span>SQUAD OPEN</span><span>OVERSEAS OPEN</span></div>{IPL_2027.franchises.map(franchise=><div className="official-franchise-row" key={franchise.id}><b>{franchise.short}</b><span>{money(franchise.purse)}</span><span>{franchise.squadVacancies}</span><span>{franchise.overseasVacancies}</span></div>)}</div>
          <span className="mode-card-select">{selectedMode==='mini-2027'?'SELECTED':'SELECT MINI AUCTION'} <ArrowRight size={15}/></span>
        </div>
      </button>
      <button type="button" className={`mode-choice scratch-choice ${selectedMode==='scratch'?'selected':''}`} onClick={()=>onSelect('scratch')} aria-pressed={selectedMode==='scratch'}>
        <span className="mode-selected-mark" aria-hidden="true"><Check size={16}/></span>
        <div className="mode-art scratch-art"><span className="mode-art-kicker">BUILD YOUR OWN LEAGUE</span><strong>START FROM<br/><em>SCRATCH.</em></strong><div className="scratch-stadium"><div className="scratch-pitch"/><span>466 PLAYERS · 10 FRANCHISES</span></div></div>
        <div className="mode-card-body"><div className="mode-card-title"><span className="mode-tag custom-tag">FULL PLAYER DATABASE</span><h2>Start From Scratch</h2><p>Every listed and retained player enters the pool. Every squad starts empty.</p></div>
           <div className="scratch-preview-stats"><article><b>{scratchCount}</b><span>AVAILABLE LOTS</span></article><article><b>0 / 25</b><span>STARTING SQUAD</span></article><article><b>{scratchPurse}</b><span>{purseSettings.mode==='common'?'COMMON PURSE | CONFIGURABLE':'INDIVIDUAL PURSES | CONFIGURABLE'}</span></article></div>
          <div className="empty-franchise-preview">{teams.map(team=><span key={team.id} style={{'--team':team.primaryColor,'--team-secondary':team.secondaryColor} as React.CSSProperties}>{team.short}<i/></span>)}</div>
          <p className="retained-price-preview">Official base prices for 282 listed players · custom configurable starts for 184 retained players</p>
          <span className="mode-card-select">{selectedMode==='scratch'?'SELECTED':'SELECT SCRATCH MODE'} <ArrowRight size={15}/></span>
        </div>
      </button>
    </div>
    <div className="mode-selection-footer"><span>MODE CHANGES RESET ANY PREVIOUS AUCTION SAFELY</span><button className="enter-room-button" disabled={!selectedMode} onClick={onContinue}>CONTINUE TO RULES <ArrowRight size={18}/></button></div>
    <footer className="entry-footer"><span>AUCTION ARENA</span><a href={IPL_2027.sources.officialOverview} target="_blank" rel="noreferrer">OFFICIAL IPL 2027 AUCTION DATA ↗</a><button className="credits-link" onClick={()=>onBack()}>BACK TO TITLE</button></footer>
  </main>
}

function TeamSelectionPage({teams,selectedTeamId,mode,onSelect,onBack,onEnter}:{teams:Team[];selectedTeamId:string;mode:AuctionMode;onSelect:(teamId:string)=>void;onBack:()=>void;onEnter:()=>void}) {
  const selected=teams.find(team=>team.id===selectedTeamId)
  const isMini=mode==='mini-2027'
  return <main className="entry-screen team-screen">
    <header className="rules-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17}/> RULES & CONFIGURATION</button><span className="entry-brand-mini"><Gavel size={17}/> AUCTION ARENA</span><span className="step-label">MODE <i/> RULES <i/> <b>TEAM</b></span></header>
    <div className="rules-heading"><span className="entry-kicker">{isMini?'OFFICIAL 2027 FRANCHISE ROSTERS':'YOUR CUSTOM AUCTION'}</span><h1>CHOOSE YOUR <em>FRANCHISE.</em></h1><p>The other nine franchises will be managed by strategic AI bidders.</p></div>
    <div className="team-selection-layout"><aside className="team-picker team-selection-picker"><div className="team-picker-grid">{teams.map(team=><button key={team.id} className={`team-select-card ${selectedTeamId===team.id?'selected':''}`} onClick={()=>onSelect(team.id)} style={{'--team':team.primaryColor,'--team-secondary':team.secondaryColor} as React.CSSProperties} aria-pressed={selectedTeamId===team.id}><TeamBadge team={team} size="small"/><span><b>{team.short}</b><small>{team.city}</small></span>{selectedTeamId===team.id&&<Check size={16}/>}</button>)}</div></aside>
      {selected?<section className="team-selection-preview" style={{'--team':selected.primaryColor,'--team-secondary':selected.secondaryColor} as React.CSSProperties}><header><TeamBadge team={selected} size="large"/><div><span className="eyebrow">{selected.city} · {mode==='mini-2027'?'OFFICIAL SQUAD':'EMPTY SQUAD'}</span><h2>{selected.name}</h2></div></header><div className="team-preview-stats"><article><span>{isMini?'AVAILABLE PURSE':'STARTING PURSE'}</span><b>{money(selected.purse)}</b></article><article><span>{isMini?'RETAINED PLAYERS':'STARTING SQUAD'}</span><b>{selected.players.length} / {selected.maxSquad}</b></article><article><span>OVERSEAS ROSTER</span><b>{selected.players.filter(isOverseasPlayer).length} / {selected.maxOverseas}</b></article><article><span>VACANCIES</span><b>{selected.maxSquad-selected.players.length}</b></article></div>
        <div className="team-preview-roster">{isMini?<><div className="team-preview-roster-heading"><b>RETAINED SQUAD</b><small>Cannot be rebid · {selected.players.length} retained</small></div><div>{selected.players.map(player=><article key={player.id}><span>{player.initials}</span><b>{player.name}</b>{player.overseas&&<small>OVERSEAS</small>}<strong>{money(player.purchasePrice??0)}</strong></article>)}</div></>:<div className="empty-custom-squad"><Shield size={23}/><b>No players retained</b><span>All 466 listed and retained players are available in the auction.</span></div>}</div>
        <button className="enter-room-button" onClick={onEnter}>ENTER THE AUCTION ROOM <ArrowRight size={18}/></button>
      </section>:<section className="team-selection-preview team-selection-placeholder"><span>SELECT A FRANCHISE TO PREVIEW ITS SQUAD</span></section>}
    </div>
    <footer className="entry-footer"><span>AUCTION ARENA</span><span>{isMini?'RETAINED PLAYERS STAY WITH THEIR OFFICIAL FRANCHISE':'ALL TEN SQUADS START EMPTY'}</span><button className="credits-link" onClick={onBack}>BACK TO RULES</button></footer>
  </main>
}

function App() {
  const {state,dispatch}=useAuction()
  const [screen,setScreen]=useState<Screen>('title')
  const [pendingMode,setPendingMode]=useState<AuctionMode|null>(null)
  const [selectedTeamId,setSelectedTeamId]=useState('')
  const [openTeamId,setOpenTeamId]=useState<string|null>(null)
  const [allSquadsOpen,setAllSquadsOpen]=useState(false)
  const [allSquadsTab,setAllSquadsTab]=useState<'squads'|'sold'>('squads')
  const [allSquadsTeam,setAllSquadsTeam]=useState('')
  const [creditsReturn,setCreditsReturn]=useState<Screen>('title')
  const user=getUserTeam(state)
  const auctionFeed=useAuctionFeed(state,user.id,screen==='auction')
  const player=state.phase==='result'?state.results[state.results.length-1]?.player??null:getCurrentPlayer(state)
  const leader=getTeam(state,state.leaderId)
  const nextPlayer=state.players[state.lotIndex+(state.phase==='result'?0:1)]
  const recent=useMemo(()=>state.bidHistory.slice(-4).reverse(),[state.bidHistory])
  const clockPercent=state.maxSeconds?state.seconds/state.maxSeconds*100:0
  const callout=getCallout(state)
  const canBid=canUserBid(state)
  const nextAmount=nextBidAmount(state.currentBid,player?.basePrice??RULES.minPrice)
  const reserveSlots=Math.max(0,user.minSquad-user.players.length-1)
  const reserveAmount=reserveSlots*RULES.minPrice
  const maxBid=Math.max(0,user.remaining-reserveAmount)
  const canPass=state.phase==='live'&&!state.userPassed&&state.leaderId!==user.id
  const leadingColor=leader?.primaryColor??user.primaryColor
  const boardTeams=[user,...state.teams.filter(team=>team.id!==user.id)]
  const drawerTeam=state.teams.find(team=>team.id===openTeamId)??null
  const lastResult=state.phase==='result'?state.results[state.results.length-1]:undefined
  const resultTeam=lastResult?.soldTo?getTeam(state,lastResult.soldTo):null
  const openCredits=(from:Screen)=>{setCreditsReturn(from);setScreen('credits')}
  const resetAuction=()=>{
    dispatch({type:'RESET'})
  }

  useEffect(()=>{
    if(screen!=='auction'||state.phase!=='live'||!nextPlayer) return
    const {sources}=getPlayerPhotoSources(nextPlayer)
    let index=0
    let preload:HTMLImageElement|null=null
    let cancelled=false
    const tryNext=()=>{
      if(cancelled||index>=sources.length) return
      preload=new Image()
      preload.onload=()=>{if(preload)preload.onerror=null}
      preload.onerror=()=>tryNext()
      preload.src=sources[index++]
    }
    tryNext()
    return ()=>{cancelled=true;if(preload){preload.onload=null;preload.onerror=null}}
  },[screen,state.phase,nextPlayer?.id,nextPlayer?.photoKey])
  useEffect(()=>{
    if(screen!=='auction') return
    const onKeyDown=(event:KeyboardEvent)=>{
      if(event.target instanceof HTMLElement && (['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)||event.target.isContentEditable)) return
      if(event.key==='Escape'){setOpenTeamId(null);setAllSquadsOpen(false);return}
      if(event.key==='t'||event.key==='T'){setAllSquadsOpen(false);setOpenTeamId(current=>current===user.id?null:user.id);return}
      if(event.key==='a'||event.key==='A'){setOpenTeamId(null);setAllSquadsOpen(value=>!value);return}
      if(event.code==='Space'){event.preventDefault();if(state.phase==='live'||state.phase==='paused')dispatch({type:'TOGGLE_PAUSE'});return}
      if(event.key==='b'||event.key==='B'||event.key==='Enter'){if(canBid)dispatch({type:'BID',teamId:user.id});return}
      if(event.key==='p'||event.key==='P'){if(state.phase==='live'&&!state.userPassed&&state.leaderId!==user.id)dispatch({type:'PASS'})}
    }
    window.addEventListener('keydown',onKeyDown)
    return ()=>window.removeEventListener('keydown',onKeyDown)
  },[screen,state.phase,state.userPassed,state.leaderId,canBid,user.id,dispatch])
  if(screen==='credits') return <CreditsPage onBack={()=>setScreen(creditsReturn)}/>
  if(screen==='mode') return <ModeSelectionPage teams={state.teams} purseSettings={state.purseSettings} selectedMode={pendingMode} onSelect={setPendingMode} onBack={()=>setScreen('title')} onContinue={()=>{if(!pendingMode)return;dispatch({type:'SET_MODE',mode:pendingMode});setSelectedTeamId('');setScreen('rules')}}/>
  if(screen==='team') return <TeamSelectionPage teams={state.teams} selectedTeamId={selectedTeamId} mode={state.mode} onSelect={teamId=>{setSelectedTeamId(teamId);dispatch({type:'SELECT_TEAM',teamId})}} onBack={()=>setScreen('rules')} onEnter={()=>{dispatch({type:'START'});setScreen('auction')}}/>

  if(screen==='title') return <main className="entry-screen title-screen">
    <div className="entry-orb orb-one"/><div className="entry-orb orb-two"/>
    <header className="entry-brand"><span className="brand-emblem"><Gavel size={20}/></span><span>IPL · DRAFT SERIES</span></header>
    <div className="title-layout">
      <section className="title-copy"><span className="entry-kicker">THE BIGGEST NIGHT IN CRICKET</span><h1>AUCTION<br/><em>ARENA</em></h1><p>Build your franchise. Back your instincts.<br/>Bring home the trophy.</p><button className="entry-button" onClick={()=>{setPendingMode(null);setScreen('mode')}}>START <ArrowRight size={19}/></button><div className="title-footnote"><span>10 FRANCHISES</span><i/><span>ONE WINNING SQUAD</span></div></section>
      <section className="title-poster" aria-label="Auction Arena season poster"><div className="poster-ring ring-a"/><div className="poster-ring ring-b"/><div className="poster-glow"/><div className="poster-ticket">THE DRAFT IS ON</div><Trophy className="poster-trophy" strokeWidth={1.2}/><strong>EVERY BID<br/>CHANGES<br/><span>THE GAME.</span></strong><div className="poster-base">IPL · AUCTION NIGHT</div><div className="poster-stamp">60<br/><small>CR</small></div></section>
    </div>
    <footer className="entry-footer"><span>AUCTION ARENA</span><span>SCOUT SMART. BID BOLD.</span><button className="credits-link" onClick={()=>openCredits('title')}>PHOTO CREDITS</button></footer>
  </main>

  if(screen==='rules') return <main className="entry-screen rules-screen">
    <header className="rules-top"><button className="back-button" onClick={()=>setScreen('mode')}><ArrowLeft size={17}/> AUCTION MODES</button><span className="entry-brand-mini"><Gavel size={17}/> AUCTION ARENA</span><span className="step-label">MODE <i/> <b>RULES</b> <i/> TEAM</span></header>
    <div className="rules-heading"><span className="entry-kicker">{state.mode==='mini-2027'?'OFFICIAL TATA IPL 2027 MINI AUCTION':'CUSTOM PLAYER DRAFT'}</span><h1>{state.mode==='mini-2027'?<>THE MINI<br/><em>AUCTION RULES.</em></>:<>SET YOUR<br/><em>AUCTION RULES.</em></>}</h1><p>{state.mode==='mini-2027'?'Retained players stay with their original franchises. Only the 282 auction-listed players can be bid on.':'All 466 players are available. Retained players use your custom starting-price rule.'}</p></div>
    <div className="rules-layout rules-config-layout"><section className="rules-content">
      <div className="rule-stats"><article className="rule-stat purse-stat"><span>{state.mode==='mini-2027'?'OFFICIAL PURSES':'TEAM PURSE'}</span><b>{state.mode==='mini-2027'?'₹8.75–47.45 Cr':state.purseSettings.mode==='common'?money(state.purseSettings.commonPurse):'INDIVIDUAL'}</b><small>{state.mode==='mini-2027'?'Actual available franchise purses':'Common or individual · hard cap'}</small></article><article className="rule-stat"><span>AVAILABLE PLAYERS</span><b>{state.mode==='mini-2027'?'282':'466'}</b><small>{state.mode==='mini-2027'?'184 stay retained':'All are auctionable'}</small></article><article className="rule-stat"><span>SQUAD / OVERSEAS</span><b>{RULES.minSquad}–{RULES.maxSquad} / {RULES.maxOverseas}</b><small>Players / overseas cap</small></article></div>
      <div className="rules-detail-grid"><article className="rules-card bid-ladder-card"><div className="rules-card-title"><span className="rules-icon"><Gavel size={17}/></span><div><b>THE BID LADDER</b><small>Increments rise with the price</small></div></div><div className="ladder-rows"><span>Below ₹1 Cr <b>+ ₹0.05 Cr</b></span><span>₹1–2 Cr <b>+ ₹0.10 Cr</b></span><span>₹2–5 Cr <b>+ ₹0.25 Cr</b></span><span>₹5–10 Cr <b>+ ₹0.50 Cr</b></span><span>₹10 Cr+ <b>+ ₹1 Cr</b></span></div></article><article className="rules-card clock-rules-card"><div className="rules-card-title"><span className="rules-icon clock-icon"><Clock3 size={17}/></span><div><b>THE CLOCK</b><small>Keep your paddle ready</small></div></div><div className="clock-rule"><strong>{RULES.openSeconds}<small>s</small></strong><span>to open each lot</span></div><div className="clock-rule"><strong>{RULES.bidSeconds}<small>s</small></strong><span>after every new bid</span></div></article></div>
      {state.mode==='mini-2027'?<><section className="official-rules-note"><b>OFFICIAL FRANCHISE ROSTERS & PURSES</b><span>Retained players are already assigned to their original franchises and cannot be purchased again. Squad limits are 18–25 with a maximum of 8 overseas players. Actual auction-list base prices are preserved.</span></section><div className="official-franchise-table rules-purse-table"><div className="official-table-head"><span>FRANCHISE</span><span>AVAILABLE PURSE</span><span>VACANCIES</span><span>OVERSEAS</span></div>{IPL_2027.franchises.map(franchise=><div className="official-franchise-row" key={franchise.id}><b>{franchise.short}</b><span>{money(franchise.purse)}</span><span>{franchise.squadVacancies}</span><span>{franchise.overseasVacancies} open</span></div>)}</div><p className="source-note">Official IPL 2027 data snapshot: {IPL_2027.purseSnapshotDate}. <a href={IPL_2027.sources.officialOverview} target="_blank" rel="noreferrer">Auction overview</a> · <a href={IPL_2027.sources.retainedList} target="_blank" rel="noreferrer">Retained list</a> · <a href={IPL_2027.sources.auctionList} target="_blank" rel="noreferrer">Auction list and base prices</a>.</p></>:<><PurseSettingsPanel settings={state.purseSettings} teams={state.teams} dispatch={dispatch}/><RetainedPricingPanel settings={state.retainedPriceSettings} dispatch={dispatch}/><section className="scratch-price-note"><b>PRICE SOURCES</b><span>282 auction-listed players retain their published 2027 reserve price. The other 184 have no official 2027 auction base price and will show as CUSTOM STARTING PRICE using your selected rule.</span></section></>}
      <article className="category-rules-card"><div><span className="eyebrow">LIVE AUCTION</span><h3>{state.mode==='mini-2027'?'282 listed players · 184 retained':'466 available players'}</h3></div><div className="category-rule-chips">{(['Capped Indian','Uncapped Indian','Capped Overseas','Uncapped Overseas'] as const).map(category=><span key={category} className={`category-chip ${categoryClass(category)}`}>{category}</span>)}</div></article>
      <button className="enter-room-button rules-continue" onClick={()=>setScreen('team')}>CONTINUE TO TEAM SELECTION <ArrowRight size={18}/></button>
    </section></div>
    <footer className="entry-footer"><span>AUCTION ARENA</span><span>{state.mode==='mini-2027'?'OFFICIAL IPL 2027 MINI AUCTION':'CUSTOM AUCTION CONFIGURATION'}</span><button className="credits-link" onClick={()=>openCredits('rules')}>PHOTO CREDITS</button></footer>
  </main>

  const lotSet=(player as (Player&{set?:string})|null)?.set
  const currentPrice=lastResult?.price??(state.currentBid||player?.basePrice||0)
  const latestSales=state.results.filter(result=>result.soldTo).slice(-6).reverse()
  const topBuys=state.results.filter(result=>result.soldTo).slice().sort((a,b)=>b.price-a.price).slice(0,3)
  const chatPlayers=new Map([...state.players,...state.results.map(result=>result.player)].map(candidate=>[candidate.id,candidate]))
  const openSquad=(teamId:string)=>{setAllSquadsOpen(false);setOpenTeamId(teamId)}
  const openAllSquads=()=>{setOpenTeamId(null);setAllSquadsTeam(user.id);setAllSquadsTab('squads');setAllSquadsOpen(true)}
  const liveBid=()=>dispatch({type:'BID',teamId:user.id})
  const livePass=()=>dispatch({type:'PASS'})
  return <div className="app-shell auction-shell" style={{'--team-accent':user.primaryColor,'--team-secondary':user.secondaryColor} as React.CSSProperties}>
    <header className="auction-topbar">
      <a className="brand" href="#" onClick={event=>{event.preventDefault();setScreen('title')}}><span className="brand-emblem"><Gavel size={18}/></span><span>Auction Arena<small>IPL auction</small></span></a>
      <div className="auction-lot-label"><span>Lot {String(Math.min(state.phase==='result'?state.lotIndex:state.lotIndex+1,state.players.length)).padStart(2,'0')} of {state.players.length}</span><b>{lotSet??player?.category??'Auction complete'}</b></div>
      <div className="topbar-bid-tools"><div className="max-bid-display"><span>Max bid</span><strong>{moneyExact(maxBid)}</strong><small>Purse less {moneyExact(reserveAmount)} squad reserve</small></div><button type="button" className="topbar-action" onClick={()=>openSquad(user.id)}>My squad <kbd>T</kbd></button><button type="button" className="topbar-action all-squads-button" onClick={openAllSquads}><Users size={16}/> All squads <kbd>A</kbd></button></div>
    </header>
    <main className="auction-layout">
      <aside className="teams-board" aria-label="Teams board">
        <header className="teams-board-title"><div><h2>Teams board</h2><span>Franchise purses</span></div><span>10 teams</span></header>
        <div className="teams-board-list">{boardTeams.map(team=>{
          const overseas=team.players.filter(isOverseasPlayer).length
          const disabled=Boolean(player&&(team.players.length>=team.maxSquad||(isOverseasPlayer(player)&&overseas>=team.maxOverseas)||team.remaining<nextAmount))
          return <TeamBoardRow key={team.id} team={team} leader={leader?.id===team.id} disabled={disabled} onSelect={()=>openSquad(team.id)}/>
        })}</div>
        <p className="minimum-squad-note">Need {Math.max(0,user.minSquad-user.players.length)} more players to reach {user.minSquad}</p>
      </aside>
      <section className="lot-column" aria-label="Current auction lot">
        {player?<><div className="lot-portrait-column" style={{'--auction-color':leadingColor} as React.CSSProperties}><PlayerPhoto key={player.id} player={player} large teamColor={leadingColor}/></div>
          <div className="lot-info-column">
            <section className="player-copy"><h1>{player.name}</h1><div className="player-country"><PlayerFlag player={player}/><span>{player.country}</span><span className="role-label">{player.role==='Unknown'?'Role not listed':player.role}</span></div>
              <div className="player-meta-row"><span className={"category-chip player-category "+categoryClass(player.category)}>{player.category}</span><span className="base-price"><span>Base price</span><b>{money(player.basePrice)}</b></span></div>
              <div className="stats-row"><div><b>{player.matches??'--'}</b><span>Matches</span></div><div><b>{player.runs?.toLocaleString()??'--'}</b><span>Runs</span></div><div><b>{player.wickets||'--'}</b><span>Wickets</span></div><div><b>{player.rating??'--'}</b><span>Form score</span></div></div>
            </section>
            <section className="bid-console" style={{'--auction-color':leadingColor} as React.CSSProperties}>
              <div className="current-bid-block"><span className="eyebrow">Current bid</span><div key={lastResult?"result-"+state.hammer:"price-"+state.currentBid} className="bid-amount price-pop">{moneyExact(currentPrice)}</div><div className="bid-leader">{lastResult?.soldTo?<><TeamBadge team={resultTeam!} size="small"/><span>Sold to {resultTeam?.short}</span></>:state.leaderId?<><TeamBadge team={leader!} size="small"/><span>Leading: {leader?.short}</span></>:<><span className="unclaimed-dot"/><span>Opening bid</span></>}</div></div>
              <div className="timer-block"><div className="timer-caption"><span>Closes in {state.phase==='live'?String(state.seconds).padStart(2,'0')+'s':'--'}</span></div><div className="timer-track"><i className={state.seconds<5?'urgent':''} style={{width:(state.phase==='live'?clockPercent:0)+'%'}}/></div><div className="timer-note">{callout??''}</div></div>
              <div className="bid-actions">{state.phase==='lobby'?<button type="button" className="primary-button bid-button" onClick={()=>dispatch({type:'START'})}><Play size={18} fill="currentColor"/> Start auction</button>:state.phase==='complete'?<button type="button" className="primary-button bid-button" onClick={()=>{resetAuction();setScreen('title')}}><RotateCcw size={18}/> Auction again</button>:<><button type="button" className="primary-button bid-button" disabled={!canBid} onClick={liveBid}><ArrowUpRight size={20}/> Bid {moneyExact(nextAmount)} <small className="shortcut-hint">B / Enter</small>{!canBid&&state.phase==='live'&&<small className="bid-reason">{state.userPassed?'You passed':state.leaderId===user.id?'You lead':user.players.length>=user.maxSquad?'Squad full':isOverseasPlayer(player)&&user.players.filter(isOverseasPlayer).length>=user.maxOverseas?'Overseas limit reached':user.remaining-nextAmount<Math.max(0,user.minSquad-user.players.length-1)*RULES.minPrice?'Not enough purse':'Bidding unavailable'}</small>}</button><button type="button" className="secondary-button pass-button" disabled={!canPass} onClick={livePass}><ArrowDownRight size={18}/>{state.userPassed?'You passed':'Pass'} <small className="shortcut-hint">P</small></button><button type="button" className="control-button pause-control" title={state.phase==='paused'?'Resume':'Pause'} onClick={()=>dispatch({type:'TOGGLE_PAUSE'})}>{state.phase==='paused'?<Play size={15}/>:<Pause size={15}/>}</button></>}</div>
              <div className="purse-after">Purse after this bid: {moneyExact(user.remaining-nextAmount)}</div>
            </section>
            <AuctionChat messages={auctionFeed.messages} teams={state.teams} players={chatPlayers} onSend={auctionFeed.sendMessage} solo/>
          </div></>:<section className="auction-complete"><Crown size={32}/><h2>{state.teams.every(team=>team.players.length>=team.minSquad)?'The squads are set':'The auction is complete'}</h2><p>Open All squads to review team rosters and the sold log.</p></section>}
      </section>
      <aside className="auction-right-rail"><section className="rail-section"><h2>Last 4 bids</h2>{recent.length?recent.map((entry,index)=>{const team=getTeam(state,entry.teamId);return team?<article className="rail-bid" key={"rail-"+entry.at+"-"+index}><TeamBadge team={team} size="small"/><div><b>{team.short}</b><span>{index===0?'Latest bid':index+' bids ago'}</span></div><strong>{moneyExact(entry.amount)}</strong></article>:null}):<p className="rail-empty">No bids yet</p>}</section>
        <section className="rail-section latest-sales"><h2>Latest sales</h2>{latestSales.length?latestSales.map((sale,index)=>{const team=state.teams.find(candidate=>candidate.id===sale.soldTo);return team?<article className="latest-sale-row" key={sale.player.id+"-"+index}><TeamBadge team={team} size="small"/><div><b>{sale.player.name}</b><span>{team.short}</span></div><strong>{moneyExact(sale.price)}</strong></article>:null}):<p className="rail-empty">Sales appear after the hammer falls.</p>}</section>
        <section className="rail-section top-buys"><h2>Top buys</h2>{topBuys.length?topBuys.map(sale=>{const team=state.teams.find(candidate=>candidate.id===sale.soldTo);return team?<article className="latest-sale-row" key={'top-'+sale.player.id}><TeamBadge team={team} size="small"/><div><b>{sale.player.name}</b><span>{team.short}</span></div><strong>{moneyExact(sale.price)}</strong></article>:null}):<p className="rail-empty">Top buys appear after the hammer falls.</p>}</section>
        <button type="button" className="rail-my-squad" onClick={()=>openSquad(user.id)}>My squad <kbd>T</kbd></button>
      </aside>
    </main>
    {drawerTeam&&<><SquadDrawer team={drawerTeam} onClose={()=>setOpenTeamId(null)}/><StickyBidBar price={currentPrice} seconds={state.seconds} callout={callout} clockPercent={clockPercent} leaderColor={leadingColor} canBid={canBid} onBid={liveBid} onPass={livePass} canPass={canPass}/></>}
    {allSquadsOpen&&<><AllSquadsOverlay teams={boardTeams} results={state.results} activeTab={allSquadsTab} setActiveTab={setAllSquadsTab} selectedTeam={allSquadsTeam||user.id} setSelectedTeam={setAllSquadsTeam} onClose={()=>setAllSquadsOpen(false)}/><StickyBidBar price={currentPrice} seconds={state.seconds} callout={callout} clockPercent={clockPercent} leaderColor={leadingColor} canBid={canBid} onBid={liveBid} onPass={livePass} canPass={canPass}/></>}
    {state.phase==='complete'&&<AuctionFinalReport state={state} onReplay={()=>{resetAuction();setScreen('rules')}}/>}
  </div>
}

export default App
