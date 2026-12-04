import { useMemo, useState } from 'react'
import { Activity, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronDown, Clock3, Crown, Gavel, Pause, Play, RotateCcw, Share2, Shield, Sparkles, Trophy, Users, Wallet, Zap } from 'lucide-react'
import { canUserBid, getCallout, getCurrentPlayer, getTeam, getUserTeam, nextBidAmount, soldCount } from './domain/auction'
import { RULES } from './data/teams'
import { useAuction } from './hooks/useAuction'
import type { Player, Team } from './domain/types'

type Screen = 'title' | 'rules' | 'auction'
const money = (n:number) => `₹${n.toFixed(n % 1 ? 2 : 0)} Cr`
const roleShort = (role:string) => ({ Batter:'BAT', Bowler:'BOWL', 'All-rounder':'AR', 'WK-Batter':'WK' }[role] ?? role)
const categoryClass = (category:string) => category.toLowerCase().replace(/ /g, '-')

function TeamLogo({team,size='normal'}:{team:Team;size?:'normal'|'small'|'large'}) {
  return <span className={`team-logo ${size}`} style={{'--team':team.primaryColor,'--team-secondary':team.secondaryColor} as React.CSSProperties}>
    <b>{team.short}</b><img src={team.logoPath} alt={`${team.name} logo`} onError={event=>{event.currentTarget.hidden=true}}/>
  </span>
}

function PlayerFlag({player}:{player:Player}) {
  return player.countryCode==='wi'
    ? <span className="wi-badge" aria-label="West Indies">WI</span>
    : <span className={`fi fi-${player.countryCode} player-flag`} role="img" aria-label={`${player.country} flag`}/>
}

function PlayerPortrait({player,large=false}:{player:Player;large?:boolean}) {
  return <div className={`portrait ${large?'portrait-large':''}`} style={{'--accent':player.accent} as React.CSSProperties}>
    <div className="portrait-glow"/><div className="portrait-orbit orbit-one"/><div className="portrait-orbit orbit-two"/>
    <div className="portrait-silhouette"><span>{player.initials}</span></div>
    <span className="portrait-tag">PLAYER DOSSIER</span>
    <span className="portrait-rating"><Sparkles size={12}/>{player.rating}<small> OVR</small></span>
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
  const overseasCount=team.players.filter(p=>p.category.endsWith('Overseas')).length
  return <section className="panel squad-panel">
    <div className="panel-title"><div><span className="eyebrow">YOUR FRANCHISE</span><h3>Squad room</h3></div><TeamLogo team={team} size="small"/></div>
    <div className="squad-summary"><strong>{team.players.length}<small> / {team.maxSquad}</small></strong><span>players signed</span><div className="squad-progress"><i style={{width:`${team.players.length/team.maxSquad*100}%`}}/></div></div>
    <div className="role-grid">{roles.map((role,i)=><div className="role-cell" key={role}><span>{roleShort(role)}</span><b>{counts[i]}</b></div>)}</div>
    <div className="squad-list">{team.players.length?team.players.slice().reverse().map(p=><div className="squad-player" key={p.id}><span className="mini-avatar" style={{'--accent':p.accent} as React.CSSProperties}>{p.initials}</span><div><b>{p.name}</b><small>{roleShort(p.role)} · {p.country}</small></div><strong>{money(p.purchasePrice ?? 0)}</strong></div>):<div className="empty-squad"><Shield size={18}/><span>Your roster is waiting for its first signing.</span></div>}</div>
    <div className="overseas-meter"><span>OVERSEAS SLOTS</span><div>{Array.from({length:team.maxOverseas},(_,i)=><i key={i} className={i<overseasCount?'filled':''}/>)}</div><b>{overseasCount}<small> / {team.maxOverseas}</small></b></div>
  </section>
}

function App() {
  const {state,dispatch}=useAuction()
  const [screen,setScreen]=useState<Screen>('title')
  const [selectedTeamId,setSelectedTeamId]=useState('')
  const [copied,setCopied]=useState(false)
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
  const selectedTeam=state.teams.find(team=>team.id===selectedTeamId)
  const resetAuction=()=>{
    dispatch({type:'RESET'})
    if(selectedTeamId) dispatch({type:'SELECT_TEAM',teamId:selectedTeamId})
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

  if(screen==='title') return <main className="entry-screen title-screen">
    <div className="entry-orb orb-one"/><div className="entry-orb orb-two"/>
    <header className="entry-brand"><span className="brand-emblem"><Gavel size={20}/></span><span>IPL · DRAFT SERIES</span></header>
    <div className="title-layout">
      <section className="title-copy"><span className="entry-kicker">THE BIGGEST NIGHT IN CRICKET</span><h1>AUCTION<br/><em>ARENA</em></h1><p>Build your franchise. Back your instincts.<br/>Bring home the trophy.</p><button className="entry-button" onClick={()=>setScreen('rules')}>START <ArrowRight size={19}/></button><div className="title-footnote"><span>10 FRANCHISES</span><i/><span>ONE WINNING SQUAD</span></div></section>
      <section className="title-poster" aria-label="Auction Arena season poster"><div className="poster-ring ring-a"/><div className="poster-ring ring-b"/><div className="poster-glow"/><div className="poster-ticket">THE DRAFT IS ON</div><Trophy className="poster-trophy" strokeWidth={1.2}/><strong>EVERY BID<br/>CHANGES<br/><span>THE GAME.</span></strong><div className="poster-base">IPL · AUCTION NIGHT</div><div className="poster-stamp">60<br/><small>CR</small></div></section>
    </div>
    <footer className="entry-footer"><span>AUCTION ARENA</span><span>SCOUT SMART. BID BOLD.</span></footer>
  </main>

  if(screen==='rules') return <main className="entry-screen rules-screen">
    <header className="rules-top"><button className="back-button" onClick={()=>setScreen('title')}><ArrowLeft size={17}/> BACK</button><span className="entry-brand-mini"><Gavel size={17}/> AUCTION ARENA</span><span className="step-label">01 <i/> 02 <i/> <b>03</b></span></header>
    <div className="rules-heading"><span className="entry-kicker">BEFORE THE HAMMER FALLS</span><h1>KNOW THE<br/><em>PLAYING FIELD.</em></h1><p>Set your limits. Pick a side. Make every crore count.</p></div>
    <div className="rules-layout">
      <section className="rules-content">
        <div className="rule-stats">
          <article className="rule-stat purse-stat"><span>TEAM PURSE</span><b>{money(RULES.purse)}</b><small>Hard cap · no borrowing</small></article>
          <article className="rule-stat"><span>SQUAD SIZE</span><b>{RULES.minSquad}–{RULES.maxSquad}</b><small>Minimum to maximum</small></article>
          <article className="rule-stat"><span>OVERSEAS LIMIT</span><b>{RULES.maxOverseas}</b><small>Players per franchise</small></article>
        </div>
        <div className="rules-detail-grid">
          <article className="rules-card bid-ladder-card"><div className="rules-card-title"><span className="rules-icon"><Gavel size={17}/></span><div><b>THE BID LADDER</b><small>Increments rise with the price</small></div></div><div className="ladder-rows"><span>Below ₹1 Cr <b>+ ₹0.05 Cr</b></span><span>₹1–2 Cr <b>+ ₹0.10 Cr</b></span><span>₹2–5 Cr <b>+ ₹0.25 Cr</b></span><span>₹5–10 Cr <b>+ ₹0.50 Cr</b></span><span>₹10 Cr+ <b>+ ₹1 Cr</b></span></div></article>
          <article className="rules-card clock-rules-card"><div className="rules-card-title"><span className="rules-icon clock-icon"><Clock3 size={17}/></span><div><b>THE CLOCK</b><small>Keep your paddle ready</small></div></div><div className="clock-rule"><strong>{RULES.openSeconds}<small>s</small></strong><span>to open each lot</span></div><div className="clock-rule"><strong>{RULES.bidSeconds}<small>s</small></strong><span>after every new bid</span></div></article>
        </div>
        <article className="category-rules-card"><div><span className="eyebrow">PLAYER POOL</span><h3>Four categories. One champion.</h3></div><div className="category-rule-chips">{(['Capped Indian','Uncapped Indian','Capped Overseas','Uncapped Overseas'] as const).map(category=><span key={category} className={`category-chip ${categoryClass(category)}`}>{category}</span>)}</div></article>
      </section>
      <aside className="team-picker">
        <div className="picker-heading"><span className="eyebrow">CHOOSE YOUR FRANCHISE</span><h2>Who are you backing?</h2><p>The remaining nine teams are AI-controlled.</p></div>
        <div className="team-picker-grid">{state.teams.map(team=><button key={team.id} className={`team-select-card ${selectedTeamId===team.id?'selected':''}`} onClick={()=>{setSelectedTeamId(team.id);dispatch({type:'SELECT_TEAM',teamId:team.id})}} style={{'--team':team.primaryColor,'--team-secondary':team.secondaryColor} as React.CSSProperties} aria-pressed={selectedTeamId===team.id}><TeamLogo team={team} size="small"/><span><b>{team.short}</b><small>{team.city}</small></span>{selectedTeamId===team.id&&<Check size={16}/>}</button>)}</div>
        <button className="enter-room-button" disabled={!selectedTeam} onClick={()=>{dispatch({type:'START'});setScreen('auction')}}>ENTER THE AUCTION ROOM <ArrowRight size={18}/></button>
      </aside>
    </div>
    <footer className="entry-footer"><span>AUCTION ARENA</span><span>RULES OF THE ROOM · SEASON 2025</span></footer>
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
          <section className={`auction-stage ${state.phase==='live'?'stage-live':''}`}>
            <div className="stage-lights"/><div className="stage-topline"><span className="stage-label"><span className="live-dot"/>{state.phase==='lobby'?'UP NEXT · AUCTION READY':state.phase==='complete'?'AUCTION COMPLETE':state.phase==='result'?'HAMMER FALLEN':'NOW ON THE BLOCK'}</span><span className="lot-number">LOT <b>{String(Math.min(state.phase==='result'?state.lotIndex:state.lotIndex+1,state.players.length)).padStart(2,'0')}</b></span></div>
            {player?<div className="player-showcase">
              <div className="player-copy"><span className="player-index">FEATURED LOT <i>— {roleShort(player.role)}</i></span><h2>{player.name.split(' ').map((part,i)=><span key={`${part}-${i}`} className={i===0?'':'name-accent'}>{part} </span>)}</h2><div className="player-country"><PlayerFlag player={player}/><span>{player.country}</span><i/> <span>{player.role}</span></div>
                <div className="player-tags"><span>{player.batting}</span>{player.bowling!=='—'&&<span>{player.bowling}</span>}</div><span className={`category-chip player-category ${categoryClass(player.category)}`}>{player.category}</span>
                <div className="stats-row"><div><b>{player.matches}</b><span>MATCHES</span></div><div><b>{player.runs.toLocaleString()}</b><span>RUNS</span></div><div><b>{player.wickets||'—'}</b><span>WICKETS</span></div><div><b>{player.rating}</b><span>RATING</span></div></div>
              </div><div className="portrait-wrap"><PlayerPortrait player={player} large/><div className="portrait-base"/></div><div className="base-price"><span>BASE PRICE</span><b>{money(player.basePrice)}</b></div>
            </div>:<div className="auction-complete"><Crown size={36}/><h2>THE SQUADS ARE SET</h2><p>The auction is complete. Reset to draft again.</p></div>}
            {state.phase==='result'&&lastResult&&<div key={state.hammer} className={`result-splash ${lastResult.soldTo?'result-sold':'result-unsold'}`} role="status" aria-live="assertive"><span className="result-kicker">LOT {String(state.lotIndex).padStart(2,'0')} · HAMMER FALLEN</span><strong>{lastResult.soldTo?'SOLD':'UNSOLD'}</strong><span className="result-detail">{lastResult.soldTo?`${resultTeam?.short} · ${money(lastResult.price)}`:'No bids received'}</span></div>}
            <div className="stage-floor"><span>AUCTION ARENA <i>✦</i> IPL DRAFT SERIES</span><span>ALL BIDS IN INDIAN RUPEES</span></div>
          </section>

          <section className="bid-console panel"><div className="current-bid-block"><span className="eyebrow">{state.phase==='result'?'FINAL PRICE':'CURRENT BID'}</span><div className="bid-amount">{money(lastResult?lastResult.price:state.currentBid||player?.basePrice||0)}</div><div className="bid-leader">{lastResult?.soldTo?<><TeamLogo team={resultTeam!} size="small"/><span>{resultTeam?.short} WON THE LOT</span></>:state.leaderId?<><TeamLogo team={leader!} size="small"/><span>{leader?.short} IS LEADING</span></>:<><span className="unclaimed-dot"/> OPENING BID</>}</div></div>
            <div className="timer-block"><div className="timer-caption"><span><Clock3 size={13}/> BIDDING CLOSES IN</span><b>{state.phase==='live'?`${String(state.seconds).padStart(2,'0')}s`:'—'}</b></div><div className="timer-track"><i className={state.seconds<=5?'urgent':''} style={{width:`${state.phase==='live'?clockPercent:0}%`}}/></div><div className="timer-note">{callout??(state.phase==='live'?'Each new bid resets the clock':'Start the auction to open bidding')}</div></div>
            <div className="bid-actions">{state.phase==='lobby'?<button className="primary-button" onClick={()=>dispatch({type:'START'})}><Play size={16} fill="currentColor"/> START AUCTION</button>:state.phase==='complete'?<button className="primary-button" onClick={()=>{resetAuction();setScreen('title')}}><RotateCcw size={16}/> DRAFT AGAIN</button>:<><button className="primary-button bid-button" disabled={!canBid} onClick={()=>dispatch({type:'BID',teamId:user.id})}><ArrowUpRight size={17}/> BID {money(nextAmount)}</button><button className="secondary-button" disabled={state.phase!=='live'||state.userPassed||state.leaderId===user.id} onClick={()=>dispatch({type:'PASS'})}><ArrowDownRight size={15}/> PASS</button><button className="control-button" title={state.phase==='paused'?'Resume':'Pause'} onClick={()=>dispatch({type:'TOGGLE_PAUSE'})}>{state.phase==='paused'?<Play size={15}/>:<Pause size={15}/>}</button></>}<button className="control-button reset-control" title="Reset auction" onClick={resetAuction}><RotateCcw size={15}/></button></div>
          </section>

          <section className="activity-panel panel"><div className="panel-title"><div><span className="eyebrow">LIVE FEED</span><h3>Bidding activity</h3></div><span className="feed-state"><Activity size={13}/> REAL-TIME</span></div><div className="activity-list">{recent.length?recent.map((entry,i)=>{const team=getTeam(state,entry.teamId)!;return <div className="activity-item" key={`${entry.at}-${i}`}><span className="activity-avatar"><TeamLogo team={team} size="small"/></span><span className="activity-copy"><b>{team.short}</b><small>{team.isUser?'You placed a bid':'Raises the paddle'}</small></span><strong>{money(entry.amount)}</strong><span className="activity-time">{i===0?'NOW':`${i+1} BIDS AGO`}</span></div>}):<div className="activity-empty"><Zap size={16}/><span>Bid activity will appear here once the lot opens.</span></div>}</div>{latest&&state.phase!=='result'&&<div className={`announcement ${latest.type}`}><span className="announcement-mark">{latest.type==='sold'?'✓':latest.type==='unsold'?'×':'✦'}</span><b>{latest.text}</b><button onClick={()=>dispatch({type:'CLEAR_ANNOUNCEMENT'})}>×</button></div>}</section>
        </div>

        <aside className="right-column"><section className="panel purse-panel"><div className="panel-title"><div><span className="eyebrow">YOUR TEAM · {user.short}</span><h3>Purse overview</h3></div><Wallet size={17}/></div><div className="purse-figure"><div><span>AVAILABLE</span><b>{money(user.remaining)}</b></div><div className="purse-total">OF {money(user.purse)}<small>MAX PURSE</small></div></div><div className="purse-bar"><i style={{width:`${user.remaining/user.purse*100}%`}}/></div><div className="purse-legend"><span><i/> REMAINING</span><span><i/> COMMITTED · {money(user.purse-user.remaining)}</span></div><div className="purse-stats"><span><Users size={14}/>{user.players.length} PLAYERS</span><span><Shield size={14}/>{user.players.filter(p=>p.category.endsWith('Overseas')).length} OVERSEAS</span></div></section><SquadPanel team={user}/>
          <section className="panel next-panel"><div className="panel-title"><div><span className="eyebrow">COMING UP</span><h3>Next on the block</h3></div><ChevronDown size={15}/></div>{nextPlayer?<div className="next-player"><PlayerPortrait player={nextPlayer}/><div><span>{roleShort(nextPlayer.role)} · {nextPlayer.country}</span><b>{nextPlayer.name}</b><small>BASE PRICE <strong>{money(nextPlayer.basePrice)}</strong></small></div><span className="next-arrow">→</span></div>:<div className="next-empty">Final player in the auction pool</div>}</section>
          <div className="strategy-tip"><span><Sparkles size={15}/></span><p><b>AUCTION INSIGHT</b> Keep a reserve for your final squad slots. A balanced bench wins tournaments.</p></div>
        </aside>
      </div>
      <footer className="footer"><span>AUCTION ARENA <i>©</i> 2025</span><span>FAIR PLAY · BIG DREAMS</span><span>RULES & FORMAT <ChevronDown size={12}/></span></footer>
    </main>
  </div>
}

export default App
