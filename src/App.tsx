import { useEffect, useMemo, useState } from 'react'
import { Activity, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, BarChart3, Check, ChevronDown, Clock3, Crown, Gavel, Pause, Play, RotateCcw, Share2, Shield, Sparkles, Trophy, Users, Wallet, Zap } from 'lucide-react'
import { canUserBid, getAuctionAnalytics, getCallout, getCurrentPlayer, getTeam, getUserTeam, isOverseasPlayer, nextBidAmount, soldCount } from './domain/auction'
import { RULES } from './data/teams'
import { players as allPlayers } from './data/players'
import { getEstimatedRetainedBasePrice, IPL_2027, MINIMUM_SCRATCH_PURSE, RETAINED_PRICE_FLOOR } from './data/ipl2027'
import photoManifest from './data/photos.json'
import { useAuction } from './hooks/useAuction'
import type { Action, AuctionMode, Player, PurseSettings, RetainedPriceSettings, Team } from './domain/types'

type Screen = 'title' | 'mode' | 'rules' | 'team' | 'auction' | 'credits'
type PhotoAttribution = { file:string; author:string; licence:string; licenceUrl:string; sourceUrl:string }
const playerPhotos=photoManifest as Record<string,PhotoAttribution|null>
const money = (n:number) => `₹${n.toFixed(n % 1 ? 2 : 0)} Cr`
const roleShort = (role:string) => ({ Batter:'BAT', Bowler:'BOWL', 'All-rounder':'AR', 'WK-Batter':'WK', Unknown:'PLAYER' }[role] ?? role)
const categoryClass = (category:string) => category.toLowerCase().replace(/ /g, '-')

function TeamLogo({team,size='normal'}:{team:Team;size?:'normal'|'small'|'large'}) {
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

function PlayerPhoto({player,large=false,teamColor}:{player:Player;large?:boolean;teamColor:string}) {
  const photo=playerPhotos[player.photoKey??player.id]
  const [loaded,setLoaded]=useState(false)
  const [failed,setFailed]=useState(!photo)
  useEffect(()=>{setLoaded(false);setFailed(!photo)},[player.id,photo?.file])
  return <div className={`player-photo ${large?'player-photo-large':''} ${loaded?'photo-loaded':''}`} style={{'--photo-team':teamColor,'--photo-category':`var(--${categoryClass(player.category)}-colour)`} as React.CSSProperties}>
    <div className="photo-fallback"><strong>{player.initials}</strong><span className="photo-fallback-country"><PlayerFlag player={player}/>{player.country}</span><small>PLAYER PORTRAIT</small></div>
    {photo&&!failed&&<img src={photo.file} alt={`Portrait of ${player.name}`} loading="eager" onLoad={()=>setLoaded(true)} onError={()=>{setFailed(true);setLoaded(false)}}/>}
    {photo&&loaded&&<span className="photo-credit" title={`Photo: ${photo.author}, ${photo.licence}`}>Photo: {photo.author}, {photo.licence}</span>}
  </div>
}

function TeamChip({team,leader}:{team:Team;leader:boolean}) {
  return <div className={`rival-chip ${leader?'is-leading':''}`} title={`${team.name} · ${money(team.remaining)} left`}>
    <TeamLogo team={team} size="small"/><div className="rival-info"><b>{team.short}</b><span>{money(team.remaining)}</span></div>
    {leader&&<i className="rival-paddle">BID</i>}
  </div>
}

function SquadPanel({team}:{team:Team}) {
  const roles = ['Batter','Bowler','All-rounder','WK-Batter']
  const counts = roles.map(role=>team.players.filter(p=>p.role===role).length)
  const overseasCount=team.players.filter(isOverseasPlayer).length
  return <section className="panel squad-panel">
    <div className="panel-title"><div><span className="eyebrow">YOUR FRANCHISE</span><h3>Squad room</h3></div><TeamLogo team={team} size="small"/></div>
    <div className="squad-summary"><strong>{team.players.length}<small> / {team.maxSquad}</small></strong><span>players signed</span><div className="squad-progress"><i style={{width:`${team.players.length/team.maxSquad*100}%`}}/></div></div>
    <div className="role-grid">{roles.map((role,i)=><div className="role-cell" key={role}><span>{roleShort(role)}</span><b>{counts[i]}</b></div>)}</div>
    <div className="squad-list">{team.players.length?team.players.slice().reverse().map(p=><div className="squad-player" key={p.id}><span className="mini-avatar" style={{'--accent':p.accent} as React.CSSProperties}>{p.initials}</span><div><b>{p.name}</b><small>{roleShort(p.role)} · {p.country}</small></div><strong>{money(p.purchasePrice ?? 0)}</strong></div>):<div className="empty-squad"><Shield size={18}/><span>Your roster is waiting for its first signing.</span></div>}</div>
    <div className="overseas-meter"><span>OVERSEAS SLOTS</span><div>{Array.from({length:team.maxOverseas},(_,i)=><i key={i} className={i<overseasCount?'filled':''}/>)}</div><b>{overseasCount}<small> / {team.maxOverseas}</small></b></div>
  </section>
}

function RetainedPriceInput({id,label,value,onCommit}:{id:string;label:string;value:number;onCommit:(value:number)=>void}) {
  const [draft,setDraft]=useState(String(value))
  useEffect(()=>setDraft(String(value)),[value])
  return <label className="retained-price-input" htmlFor={id}><span>{label}</span><div><b>₹</b><input id={id} type="number" min={RETAINED_PRICE_FLOOR} max={500} step={0.05} value={draft} onChange={event=>setDraft(event.target.value)} onBlur={()=>{const amount=Number(draft);if(Number.isFinite(amount)&&amount>=RETAINED_PRICE_FLOOR&&amount<=500)onCommit(Math.round(amount*100)/100);else setDraft(String(value))}}/><small>Cr</small></div></label>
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
    <div className="purse-config-note">Each estimate stays at or above ₹0.75 Cr. Official retention salaries are stored separately and never reused as auction base prices. Listed auction players keep their official 2027 base prices.</div>
  </section>
}

function PurseInput({id,label,value,onCommit}:{id:string;label:string;value:number;onCommit:(value:number)=>void}) {
  const [draft,setDraft]=useState(String(value))
  useEffect(()=>setDraft(String(value)),[value])
  return <label className="purse-input" htmlFor={id}><span>{label}</span><div><b>₹</b><input id={id} type="number" min={MINIMUM_SCRATCH_PURSE} max={500} step={0.1} value={draft} onChange={event=>setDraft(event.target.value)} onBlur={()=>{const amount=Number(draft);if(Number.isFinite(amount)&&amount>=MINIMUM_SCRATCH_PURSE&&amount<=500)onCommit(Math.round(amount*100)/100);else setDraft(String(value))}}/><small>Cr</small></div></label>
}

function PurseSettingsPanel({settings,teams,dispatch}:{settings:PurseSettings;teams:Team[];dispatch:(action:Action)=>void}) {
  const commit=(next:PurseSettings)=>dispatch({type:'CONFIGURE_PURSE',settings:next})
  return <section className="purse-settings-card">
    <div className="purse-settings-heading"><span className="eyebrow">FRANCHISE FINANCE</span><h3>Set the purse</h3><p>Every bid and AI decision uses these limits.</p></div>
    <div className="purse-mode" role="group" aria-label="Purse configuration mode">
      <button type="button" className={settings.mode==='common'?'active':''} aria-pressed={settings.mode==='common'} onClick={()=>commit({...settings,mode:'common'})}>COMMON PURSE</button>
      <button type="button" className={settings.mode==='individual'?'active':''} aria-pressed={settings.mode==='individual'} onClick={()=>commit({...settings,mode:'individual'})}>INDIVIDUAL PURSES</button>
    </div>
    {settings.mode==='common'
      ? <PurseInput id="common-purse" label="Each franchise" value={settings.commonPurse} onCommit={value=>commit({...settings,commonPurse:value})}/>
      : <div className="individual-purses">{teams.map(team=><PurseInput key={team.id} id={`purse-${team.id}`} label={`${team.short} · ${team.city}`} value={settings.teamPurses[team.id]??settings.commonPurse} onCommit={value=>commit({...settings,teamPurses:{...settings.teamPurses,[team.id]:value}})}/>)}</div>}
    <div className="purse-config-note">Purse values range from ₹13.50 Cr (18 × the retained-player floor) to ₹500 Cr. Changes apply before the auction starts.</div>
  </section>
}

function ResultAnimation({player,team,sold}:{player:Player;team:Team|null;sold:boolean}) {
  if(!sold||!team) return <div className="unsold-dissolve" aria-hidden="true"><span>LOT RELEASED</span></div>
  return <div className="sold-ceremony" aria-hidden="true">
    <div className="hammer-strike"><Gavel size={55} strokeWidth={1.7}/><i/></div>
    <div className="sold-gold-banner"><span>THE HAMMER FALLS</span><b>SOLD</b><small>{team.short} · SQUAD SIGNING</small></div>
    <div className="sold-portrait-flight"><PlayerPhoto player={player} teamColor={team.primaryColor}/></div>
    <div className="squad-bag-target" style={{'--bag-team':team.primaryColor} as React.CSSProperties}><TeamLogo team={team} size="small"/><span>SQUAD BAG</span></div>
  </div>
}

function AuctionFinalReport({state,onReplay}:{state:ReturnType<typeof useAuction>['state'];onReplay:()=>void}) {
  const analytics=getAuctionAnalytics(state)
  const leader=analytics.teams.find(report=>report.team.players.length>0)
  return <section className="final-report">
    <div className="final-report-heading"><div><span className="eyebrow"><BarChart3 size={13}/> THE AUCTION BOOK IS CLOSED</span><h2>THE SQUADS ARE <em>SET.</em></h2><p>{analytics.incompleteSquads?`${analytics.incompleteSquads} franchises finished below the ${RULES.minSquad}-player minimum because the current pool contains only ${state.players.length} players.`:'Every franchise met the minimum squad size.'}</p></div><button className="primary-button" onClick={onReplay}><RotateCcw size={15}/> NEW AUCTION</button></div>
    <div className="analytics-tiles"><article><span>LOTS SOLD</span><b>{analytics.soldCount}<small> / {state.results.length}</small></b></article><article><span>LEAGUE SPEND</span><b>{money(analytics.totalSpend)}</b></article><article><span>TOP SALE</span><b>{analytics.highestSale?money(analytics.highestSale.price):'—'}</b><small>{analytics.highestSale?.player.name??'No players sold'}</small></article><article><span>TOP RATED SQUAD</span><b>{leader?.team.short??'—'}</b><small>{leader?`${leader.averageRating} avg rating · ${leader.team.players.length} players`:''}</small></article></div>
    <div className="final-team-grid">{analytics.teams.map((report,index)=><article key={report.team.id} className="final-team-card" style={{'--team':report.team.primaryColor,'--team-secondary':report.team.secondaryColor} as React.CSSProperties}><header><span className="final-rank">{String(index+1).padStart(2,'0')}</span><TeamLogo team={report.team} size="small"/><div><b>{report.team.name}</b><small>{report.squadComplete?'MINIMUM MET':`SHORT ${report.team.minSquad-report.team.players.length} PLAYER${report.team.minSquad-report.team.players.length===1?'':'S'}`}</small></div><strong>{report.averageRating}<small> AVG</small></strong></header><div className="final-team-stats"><span>{report.team.players.length}/{report.team.maxSquad} players</span><span>{report.overseasCount}/{report.team.maxOverseas} overseas</span><span>{money(report.spend)} spent</span><span>{money(report.team.remaining)} left</span></div><div className="final-roster">{report.team.players.length?report.team.players.map(player=><div key={player.id}><span>{player.initials}</span><b>{player.name}</b><small>{money(player.purchasePrice??0)}</small></div>):<p>No players acquired.</p>}</div></article>)}</div>
  </section>
}

function CreditsPage({onBack}:{onBack:()=>void}) {
  const listed=allPlayers.flatMap(player=>playerPhotos[player.id]?[{player,photo:playerPhotos[player.id]!}]:[])
  return <main className="entry-screen credits-screen">
    <header className="rules-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17}/> BACK</button><span className="entry-brand-mini"><Gavel size={17}/> AUCTION ARENA</span><span className="step-label">PHOTO <i/> CREDITS</span></header>
    <div className="rules-heading"><span className="entry-kicker">OPEN LICENSE ATTRIBUTION</span><h1>PHOTO<br/><em>CREDITS.</em></h1><p>{listed.length} portraits are included. Each photo is credited to its Commons author and license.</p></div>
    {listed.length?<div className="credits-grid">{listed.map(({player,photo})=><article className="credit-card" key={player.id}><img src={photo.file} alt={`Portrait of ${player.name}`}/><div className="credit-copy"><span className={`category-chip ${categoryClass(player.category)}`}>{player.category}</span><h2>{player.name}</h2><p>Photo: {photo.author}</p><a href={photo.licenceUrl} target="_blank" rel="noreferrer">{photo.licence}</a><a href={photo.sourceUrl} target="_blank" rel="noreferrer">View source on Wikimedia Commons ↗</a></div></article>)}</div>:<div className="credits-empty">No portraits are currently included.</div>}
    <footer className="entry-footer"><span>{listed.length} PHOTOS CREDITED</span><span>UNAVAILABLE OR UNAPPROVED IMAGES ARE NOT USED</span></footer>
  </main>
}

function ModeSelectionPage({teams,purseSettings,selectedMode,onSelect,onBack,onContinue}:{teams:Team[];purseSettings:PurseSettings;selectedMode:AuctionMode|null;onSelect:(mode:AuctionMode)=>void;onBack:()=>void;onContinue:()=>void}) {
  const scratchPurse=purseSettings.mode==='common'?money(purseSettings.commonPurse):'INDIVIDUAL'
  return <main className="entry-screen mode-screen">
    <header className="rules-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17}/> BACK</button><span className="entry-brand-mini"><Gavel size={17}/> AUCTION ARENA</span><span className="step-label">01 <i/> 02 <i/> 03</span></header>
    <div className="rules-heading mode-heading"><span className="entry-kicker">CHOOSE YOUR AUCTION NIGHT</span><h1>HOW WILL YOU <em>PLAY?</em></h1><p>Pick an official 2027 mini auction or build a brand-new league from the complete player database.</p></div>
    <div className="mode-choice-grid">
      <button type="button" className={`mode-choice mini-choice ${selectedMode==='mini-2027'?'selected':''}`} onClick={()=>onSelect('mini-2027')} aria-pressed={selectedMode==='mini-2027'}>
        <div className="mode-art mini-art"><span className="mode-art-kicker">TATA IPL · 2027</span><strong>THE MINI<br/><em>AUCTION.</em></strong><div className="mini-art-hammer"><Gavel size={60}/></div><span className="mode-art-date">GOA · 16 DECEMBER</span></div>
        <div className="mode-card-body"><div className="mode-card-title"><span className="mode-tag official-tag">OFFICIAL PLAYER LIST</span><h2>Mini Auction 2027</h2><p>Retained cores stay with their franchises. Bid only on the officially listed players.</p></div>
          <div className="mode-counts"><div><b>282</b><span>AUCTION LISTED</span></div><i/><div><b>184</b><span>RETAINED</span></div><i/><div><b>466</b><span>DATABASE</span></div></div>
          <div className="official-franchise-table"><div className="official-table-head"><span>FRANCHISE</span><span>AVAILABLE PURSE</span><span>SQUAD OPEN</span><span>OVERSEAS OPEN</span></div>{IPL_2027.franchises.map(franchise=><div className="official-franchise-row" key={franchise.id}><b>{franchise.short}</b><span>{money(franchise.purse)}</span><span>{franchise.squadVacancies}</span><span>{franchise.overseasVacancies}</span></div>)}</div>
          <span className="mode-card-select">{selectedMode==='mini-2027'?'SELECTED':'SELECT MINI AUCTION'} <ArrowRight size={15}/></span>
        </div>
      </button>
      <button type="button" className={`mode-choice scratch-choice ${selectedMode==='scratch'?'selected':''}`} onClick={()=>onSelect('scratch')} aria-pressed={selectedMode==='scratch'}>
        <div className="mode-art scratch-art"><span className="mode-art-kicker">BUILD YOUR OWN LEAGUE</span><strong>START FROM<br/><em>SCRATCH.</em></strong><div className="scratch-stadium"><div className="scratch-pitch"/><span>466 PLAYERS · 10 FRANCHISES</span></div></div>
        <div className="mode-card-body"><div className="mode-card-title"><span className="mode-tag custom-tag">FULL PLAYER DATABASE</span><h2>Start From Scratch</h2><p>Every listed and retained player enters the pool. Every squad starts empty.</p></div>
          <div className="scratch-preview-stats"><article><b>466</b><span>AVAILABLE LOTS</span></article><article><b>0 / 25</b><span>STARTING SQUAD</span></article><article><b>{scratchPurse}</b><span>{purseSettings.mode==='common'?'COMMON PURSE · CONFIGURABLE':'INDIVIDUAL PURSES · CONFIGURABLE'}</span></article></div>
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
    <div className="team-selection-layout"><aside className="team-picker team-selection-picker"><div className="team-picker-grid">{teams.map(team=><button key={team.id} className={`team-select-card ${selectedTeamId===team.id?'selected':''}`} onClick={()=>onSelect(team.id)} style={{'--team':team.primaryColor,'--team-secondary':team.secondaryColor} as React.CSSProperties} aria-pressed={selectedTeamId===team.id}><TeamLogo team={team} size="small"/><span><b>{team.short}</b><small>{team.city}</small></span>{selectedTeamId===team.id&&<Check size={16}/>}</button>)}</div></aside>
      {selected?<section className="team-selection-preview" style={{'--team':selected.primaryColor,'--team-secondary':selected.secondaryColor} as React.CSSProperties}><header><TeamLogo team={selected} size="large"/><div><span className="eyebrow">{selected.city} · {mode==='mini-2027'?'OFFICIAL SQUAD':'EMPTY SQUAD'}</span><h2>{selected.name}</h2></div></header><div className="team-preview-stats"><article><span>{isMini?'AVAILABLE PURSE':'STARTING PURSE'}</span><b>{money(selected.purse)}</b></article><article><span>{isMini?'RETAINED PLAYERS':'STARTING SQUAD'}</span><b>{selected.players.length} / {selected.maxSquad}</b></article><article><span>OVERSEAS ROSTER</span><b>{selected.players.filter(isOverseasPlayer).length} / {selected.maxOverseas}</b></article><article><span>VACANCIES</span><b>{selected.maxSquad-selected.players.length}</b></article></div>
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
  const [copied,setCopied]=useState(false)
  const [creditsReturn,setCreditsReturn]=useState<Screen>('title')
  const user=getUserTeam(state)
  const player=state.phase==='result'?state.results[state.results.length-1]?.player??null:getCurrentPlayer(state)
  const leader=getTeam(state,state.leaderId)
  const nextPlayer=state.players[state.lotIndex+(state.phase==='result'?0:1)]
  const recent=useMemo(()=>state.bidHistory.slice(-4).reverse(),[state.bidHistory])
  const latest=state.announcement
  const clockPercent=state.maxSeconds?state.seconds/state.maxSeconds*100:0
  const callout=getCallout(state)
  const canBid=canUserBid(state)
  const nextAmount=nextBidAmount(state.currentBid,player?.basePrice??RULES.minPrice)
  const lastResult=state.phase==='result'?state.results[state.results.length-1]:undefined
  const resultTeam=lastResult?.soldTo?getTeam(state,lastResult.soldTo):null
  const openCredits=(from:Screen)=>{setCreditsReturn(from);setScreen('credits')}
  const resetAuction=()=>{
    dispatch({type:'RESET'})
  }

  const shareInvite=async()=>{
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(()=>setCopied(false),1800)
    } catch {
      setCopied(false)
    }
  }

  useEffect(()=>{
    const upcoming=nextPlayer?playerPhotos[nextPlayer.photoKey??nextPlayer.id]:null
    if(screen!=='auction'||state.phase!=='live'||!upcoming?.file) return
    const preload=new Image()
    preload.src=upcoming.file
    return ()=>{preload.onload=null;preload.onerror=null}
  },[screen,state.phase,nextPlayer?.id])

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

  return <div className="app-shell" style={{'--team-accent':user.primaryColor,'--team-secondary':user.secondaryColor} as React.CSSProperties}>
    <header className="topbar">
      <a className="brand" href="#" onClick={event=>{event.preventDefault();setScreen('title')}}><span className="brand-emblem"><Gavel size={18}/></span><span>AUCTION<span className="gold"> ARENA</span><small>INDIAN PREMIER LEAGUE · SEASON 2025</small></span></a>
      <div className="header-center"><span className="live-dot"/> LIVE AUCTION <i/> <span>LOT {String(Math.min(state.phase==='result'?state.lotIndex:state.lotIndex+1,state.players.length)).padStart(2,'0')} <small>/ {state.players.length}</small></span></div>
      <div className="header-actions"><button className="share-button" onClick={shareInvite}>{copied?<Check size={15}/>:<Share2 size={15}/>} {copied?'LINK COPIED':'SHARE / INVITE'}</button><span className="header-divider"/><TeamLogo team={user} size="small"/></div>
    </header>

    <main className="dashboard">
      <section className="hero-row"><div><div className="breadcrumb">AUCTION ROOM <span>/</span> <b>{user.name.toUpperCase()}</b></div><h1>THE <em>AUCTION</em> FLOOR</h1><p>Every bid is a move. Build a side worthy of the trophy.</p></div><div className="hero-metrics"><div className="metric"><span>PLAYERS SOLD</span><b>{String(soldCount(state)).padStart(2,'0')}<small> / {state.players.length}</small></b></div><div className="metric"><span>LOTS REMAINING</span><b>{String(Math.max(0,state.players.length-state.lotIndex)).padStart(2,'0')}</b></div><div className="metric session"><span>SESSION</span><b><span className="live-dot"/>{state.phase==='live'?'LIVE':state.phase==='paused'?'PAUSED':state.phase==='complete'?'COMPLETE':state.phase==='result'?'HAMMER':'READY'}</b></div></div></section>

      <section className="rivals-strip"><div className="rivals-heading"><span>THE OTHER NINE</span><b>RIVALS · PURSE LEFT</b></div>{state.teams.filter(team=>!team.isUser).map(team=><TeamChip key={team.id} team={team} leader={leader?.id===team.id}/>)}</section>

      <div className="content-grid">
        <div className="left-column">
          <section className={`auction-stage ${state.phase==='live'?'stage-live':''} ${state.phase==='result'&&lastResult&&!lastResult.soldTo?'result-unsold-state':''}`}>
            <div className="stage-lights"/><div className="stage-topline"><span className="stage-label"><span className="live-dot"/>{state.phase==='lobby'?'UP NEXT · AUCTION READY':state.phase==='complete'?'AUCTION COMPLETE':state.phase==='result'?'HAMMER FALLEN':'NOW ON THE BLOCK'}</span><span className="lot-number">LOT <b>{String(Math.min(state.phase==='result'?state.lotIndex:state.lotIndex+1,state.players.length)).padStart(2,'0')}</b></span></div>
            {player?<div className="player-showcase">
              <div className="player-copy"><span className="player-index">{state.mode==='mini-2027'?'OFFICIAL LOT':'FEATURED LOT'} <i>— {roleShort(player.role)}</i></span><h2>{player.name.split(' ').map((part,i)=><span key={`${part}-${i}`} className={i===0?'':'name-accent'}>{part} </span>)}</h2><div className="player-country"><PlayerFlag player={player}/><span>{player.country}</span><i/> <span>{player.role==='Unknown'?'Role not listed':player.role}</span></div>
                <div className="player-tags"><span>{player.batting}</span>{player.bowling!=='—'&&<span>{player.bowling}</span>}</div><span className={`category-chip player-category ${categoryClass(player.category)}`}>{player.category}</span>
                <div className="stats-row"><div><b>{player.matches??'—'}</b><span>MATCHES</span></div><div><b>{player.runs?.toLocaleString()??'—'}</b><span>RUNS</span></div><div><b>{player.wickets||'—'}</b><span>WICKETS</span></div><div><b>{player.rating??'—'}</b><span>RATING</span></div></div>
              </div><div className="portrait-wrap"><PlayerPhoto key={player.id} player={player} large teamColor={user.primaryColor}/></div><div className="base-price" title={player.valuationReason ?? ''}><span>{player.basePriceSource==='custom-retained-start'?'ESTIMATED SCRATCH START':player.basePriceSource==='official-auction-list'?'OFFICIAL BASE PRICE':'BASE PRICE'}</span><b>{money(player.basePrice)}</b>{player.estimatedMarketValue!==undefined&&<small>MARKET EST. {money(player.estimatedMarketValue)}</small>}</div>
            </div>:<div className="auction-complete"><Crown size={36}/><h2>{state.teams.every(team=>team.players.length>=team.minSquad)?'THE SQUADS ARE SET':'THE AUCTION IS COMPLETE'}</h2><p>Final rosters and auction analytics are ready below.</p></div>}
            {state.phase==='result'&&lastResult&&<div key={state.hammer} className={`result-splash ${lastResult.soldTo?'result-sold':'result-unsold'}`} role="status" aria-live="assertive"><ResultAnimation player={lastResult.player} team={resultTeam} sold={Boolean(lastResult.soldTo)}/><span className="result-kicker">LOT {String(state.lotIndex).padStart(2,'0')} · HAMMER FALLEN</span><strong>{lastResult.soldTo?'SOLD':'UNSOLD'}</strong><span className="result-detail">{lastResult.soldTo?`${resultTeam?.short} · ${money(lastResult.price)}`:'No bids received'}</span></div>}
            <div className="stage-floor"><span>AUCTION ARENA <i>✦</i> IPL DRAFT SERIES</span><span>ALL BIDS IN INDIAN RUPEES</span></div>
          </section>

          <section className="bid-console panel"><div className="current-bid-block"><span className="eyebrow">{state.phase==='result'?'FINAL PRICE':'CURRENT BID'}</span><div className="bid-amount">{money(lastResult?lastResult.price:state.currentBid||player?.basePrice||0)}</div><div className="bid-leader">{lastResult?.soldTo?<><TeamLogo team={resultTeam!} size="small"/><span>{resultTeam?.short} WON THE LOT</span></>:state.leaderId?<><TeamLogo team={leader!} size="small"/><span>{leader?.short} IS LEADING</span></>:<><span className="unclaimed-dot"/> OPENING BID</>}</div></div>
            <div className="timer-block"><div className="timer-caption"><span><Clock3 size={13}/> BIDDING CLOSES IN</span><b>{state.phase==='live'?`${String(state.seconds).padStart(2,'0')}s`:'—'}</b></div><div className="timer-track"><i className={state.seconds<=5?'urgent':''} style={{width:`${state.phase==='live'?clockPercent:0}%`}}/></div><div className="timer-note">{callout??(state.phase==='live'?'Each new bid resets the clock':'Start the auction to open bidding')}</div></div>
            <div className="bid-actions">{state.phase==='lobby'?<button className="primary-button" onClick={()=>dispatch({type:'START'})}><Play size={16} fill="currentColor"/> START AUCTION</button>:state.phase==='complete'?<button className="primary-button" onClick={()=>{resetAuction();setScreen('title')}}><RotateCcw size={16}/> DRAFT AGAIN</button>:<><button className="primary-button bid-button" disabled={!canBid} onClick={()=>dispatch({type:'BID',teamId:user.id})}><ArrowUpRight size={17}/> BID {money(nextAmount)}</button><button className="secondary-button" disabled={state.phase!=='live'||state.userPassed||state.leaderId===user.id} onClick={()=>dispatch({type:'PASS'})}><ArrowDownRight size={15}/> PASS</button><button className="control-button" title={state.phase==='paused'?'Resume':'Pause'} onClick={()=>dispatch({type:'TOGGLE_PAUSE'})}>{state.phase==='paused'?<Play size={15}/>:<Pause size={15}/>}</button></>}<button className="control-button reset-control" title="Reset auction" onClick={resetAuction}><RotateCcw size={15}/></button></div>
          </section>

          <section className="activity-panel panel"><div className="panel-title"><div><span className="eyebrow">LIVE FEED</span><h3>Bidding activity</h3></div><span className="feed-state"><Activity size={13}/> REAL-TIME</span></div><div className="activity-list">{recent.length?recent.map((entry,i)=>{const team=getTeam(state,entry.teamId)!;return <div className="activity-item" key={`${entry.at}-${i}`}><span className="activity-avatar"><TeamLogo team={team} size="small"/></span><span className="activity-copy"><b>{team.short}</b><small>{team.isUser?'You placed a bid':'Raises the paddle'}</small></span><strong>{money(entry.amount)}</strong><span className="activity-time">{i===0?'NOW':`${i+1} BIDS AGO`}</span></div>}):<div className="activity-empty"><Zap size={16}/><span>Bid activity will appear here once the lot opens.</span></div>}</div>{latest&&state.phase!=='result'&&<div className={`announcement ${latest.type}`}><span className="announcement-mark">{latest.type==='sold'?'✓':latest.type==='unsold'?'×':'✦'}</span><b>{latest.text}</b><button onClick={()=>dispatch({type:'CLEAR_ANNOUNCEMENT'})}>×</button></div>}</section>
        </div>

        <aside className="right-column"><section className="panel purse-panel"><div className="panel-title"><div><span className="eyebrow">YOUR TEAM · {user.short}</span><h3>Purse overview</h3></div><Wallet size={17}/></div><div className="purse-figure"><div><span>AVAILABLE</span><b>{money(user.remaining)}</b></div><div className="purse-total">OF {money(user.purse)}<small>{state.mode==='mini-2027'?'AVAILABLE AT AUCTION':'MAX PURSE'}</small></div></div><div className="purse-bar"><i style={{width:`${user.remaining/user.purse*100}%`}}/></div><div className="purse-legend"><span><i/> REMAINING</span><span><i/> COMMITTED · {money(user.purse-user.remaining)}</span></div><div className="purse-stats"><span><Users size={14}/>{user.players.length} PLAYERS</span><span><Shield size={14}/>{user.players.filter(isOverseasPlayer).length} OVERSEAS</span></div></section><SquadPanel team={user}/>
          <section className="panel next-panel"><div className="panel-title"><div><span className="eyebrow">COMING UP</span><h3>Next on the block</h3></div><ChevronDown size={15}/></div>{nextPlayer?<div className="next-player"><PlayerPhoto key={nextPlayer.id} player={nextPlayer} teamColor={user.primaryColor}/><div><span>{roleShort(nextPlayer.role)} · {nextPlayer.country}</span><b>{nextPlayer.name}</b><small>{nextPlayer.basePriceSource==='custom-retained-start'?'CUSTOM START':'OFFICIAL BASE'} <strong>{money(nextPlayer.basePrice)}</strong></small></div><span className="next-arrow">→</span></div>:<div className="next-empty">Final player in the auction pool</div>}</section>
          <div className="strategy-tip"><span><Sparkles size={15}/></span><p><b>AUCTION INSIGHT</b> Keep a reserve for your final squad slots. A balanced bench wins tournaments.</p></div>
        </aside>
      </div>
      {state.phase==='complete'&&<AuctionFinalReport state={state} onReplay={()=>{resetAuction();setScreen('rules')}}/>}
      <footer className="footer"><span>AUCTION ARENA <i>©</i> 2025</span><span>FAIR PLAY · BIG DREAMS</span><button className="footer-credits" onClick={()=>openCredits('auction')}>PHOTO CREDITS <ChevronDown size={12}/></button></footer>
    </main>
  </div>
}

export default App
