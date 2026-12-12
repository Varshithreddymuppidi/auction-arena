import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronDown,
  Clock3,
  Crown,
  Gavel,
  ListOrdered,
  LogOut,
  MessageSquare,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Shield,
  SlidersHorizontal,
  Sun,
  Users,
  X,
} from 'lucide-react'
import { CLOCK_PRESETS, RULES } from '../data/teams.ts'
import {
  getAuctionAnalytics,
  getAuctionSets,
  getBidEligibility,
  getCallout,
  getCurrentPlayer,
  getCurrentSetInfo,
  getMaxBid,
  getPlayerSetLabel,
  getTeam,
  getUpcomingPlayers,
  isOverseasPlayer,
  nextBidAmount,
} from '../domain/auction.ts'
import type { ClientMessage, RoomState, Team } from '../domain/types.ts'
import { PlayerFlag, PlayerMonogramCard, TeamBadge, categoryClass, money, moneyExact } from './Badges.tsx'
import { RoomChat } from './RoomChat.tsx'
import { AllSquadsOverlay, SquadDrawer } from './SquadViews.tsx'
import { HostSettingsPanel } from './HostSettingsPanel.tsx'
import { useTheme } from '../hooks/useTheme.ts'

function TeamBoardRow({
  team,
  ownerName,
  online,
  isSelf,
  leader,
  passed,
  disabled,
  onSelect,
}: {
  team: Team
  ownerName: string | null
  online: boolean
  isSelf: boolean
  leader: boolean
  passed: boolean
  disabled: boolean
  onSelect: () => void
}) {
  const overseas = team.players.filter(isOverseasPlayer).length
  const roles: [string, string][] = [
    ['WK-Batter', 'WK'],
    ['Bowler', 'Bowl'],
    ['All-rounder', 'AR'],
    ['Batter', 'Bat'],
  ]
  const needs =
    team.players.length >= 5
      ? roles.filter(([role]) => !team.players.some(player => player.role === role)).map(([, short]) => short)
      : []
  const purseRatio = team.purse > 0 ? Math.max(0, Math.min(1, team.remaining / team.purse)) : 0

  return (
    <button
      type="button"
      className={`team-board-row ${isSelf ? 'is-user' : ''} ${leader ? 'is-leading' : ''} ${
        !ownerName ? 'unclaimed-team' : ''
      } ${disabled ? 'cannot-bid' : ''}`}
      style={{ '--team': team.primaryColor } as React.CSSProperties}
      onClick={onSelect}
      aria-label={`Open ${team.name} squad. ${moneyExact(team.remaining)} purse left`}
    >
      <span className="team-board-head">
        <TeamBadge team={team} size="small" />
        <span className="team-board-name">
          <b>{team.short}</b>
          <small>
            {ownerName ? (
              <>
                <i className={`presence-dot ${online ? 'on' : 'off'}`} aria-hidden="true" />
                {ownerName}
                {isSelf ? ' (You)' : ''}
              </>
            ) : (
              'Open · No bidder'
            )}
          </small>
        </span>
        <strong>{moneyExact(team.remaining)}</strong>
      </span>
      <span className="team-purse-track">
        <i style={{ width: `${purseRatio * 100}%` }} />
      </span>
      <span className="team-board-meta">
        <span>
          {team.players.length}/{team.maxSquad} players · {overseas}/{team.maxOverseas} OS
        </span>
        {leader && <em className="state-chip leading">LEADING</em>}
        {!leader && passed && <em className="state-chip passed">PASSED</em>}
      </span>
      {needs.length > 0 && (
        <span className="team-needs">
          {needs.map(need => (
            <small key={need}>Need {need}</small>
          ))}
        </span>
      )}
    </button>
  )
}

function StickyBidBar({
  price,
  nextAmount,
  isHost,
  seconds,
  callout,
  clockPercent,
  leaderColor,
  canBid,
  canPass,
  hasTeam,
  onBid,
  onPass,
}: {
  price: number
  nextAmount: number
  isHost: boolean
  seconds: number
  callout: string | null
  clockPercent: number
  leaderColor: string
  canBid: boolean
  canPass: boolean
  hasTeam: boolean
  onBid: () => void
  onPass: () => void
}) {
  return (
    <div className="sticky-bid-bar" style={{ '--auction-color': leaderColor } as React.CSSProperties}>
      <div className="sticky-bid-info">
        <strong>{moneyExact(price)}</strong>
        {isHost && (
          <>
            <span>
              {seconds}s{callout ? ` · ${callout}` : ''}
            </span>
            <i className={seconds < 5 ? 'urgent' : ''} style={{ width: `${clockPercent}%` }} />
          </>
        )}
      </div>
      {hasTeam ? (
        <>
          <button type="button" disabled={!canBid} onClick={onBid}>
            Bid {moneyExact(nextAmount)}
          </button>
          <button type="button" className="pass-action" disabled={!canPass} onClick={onPass}>
            Pass
          </button>
        </>
      ) : (
        <span className="spectator-chip">Spectating</span>
      )}
    </div>
  )
}

function AuctionFinalReport({
  state,
  isHost,
  onReplay,
  onLeave,
}: {
  state: RoomState
  isHost: boolean
  onReplay: () => void
  onLeave: () => void
}) {
  const analytics = getAuctionAnalytics(state)
  const leader = analytics.teams.find(report => report.team.players.length > 0)

  return (
    <section className="final-report" aria-label="Final auction summary">
      <div className="final-report-heading">
        <div>
          <span className="eyebrow">
            <BarChart3 size={14} /> THE AUCTION BOOK IS CLOSED
          </span>
          <h2>
            THE SQUADS ARE <em>SET.</em>
          </h2>
          <p>
            {analytics.incompleteSquads
              ? `${analytics.incompleteSquads} active franchise${
                  analytics.incompleteSquads === 1 ? '' : 's'
                } finished below the ${RULES.minSquad}-player minimum.`
              : 'Every active franchise met the minimum squad requirement.'}
          </p>
        </div>
        <div className="final-report-actions">
          {isHost && (
            <button type="button" className="primary-cta" onClick={onReplay}>
              <RotateCcw size={14} />
              <span>New Auction (Lobby)</span>
            </button>
          )}
          <button type="button" className="secondary-button" onClick={onLeave}>
              <LogOut size={14} />
            <span>Leave Room</span>
          </button>
        </div>
      </div>

      <div className="analytics-tiles">
        <article>
          <span>LOTS SOLD</span>
          <b>
            {analytics.soldCount}
            <small> / {state.results.length}</small>
          </b>
        </article>
        <article>
          <span>LEAGUE SPEND</span>
          <b>{money(analytics.totalSpend)}</b>
        </article>
        <article>
          <span>TOP SALE</span>
          <b>{analytics.highestSale ? money(analytics.highestSale.price) : '—'}</b>
          <small>{analytics.highestSale?.player.name ?? 'No players sold'}</small>
        </article>
        <article>
          <span>TOP RATED SQUAD</span>
          <b>{leader?.team.short ?? '—'}</b>
          <small>
            {leader ? `${leader.averageRating} avg · ${leader.team.players.length} players` : 'No squads'}
          </small>
        </article>
      </div>

      <div className="final-team-grid">
        {analytics.teams.map((report, index) => (
          <article
            key={report.team.id}
            className="final-team-card"
            style={{ '--team': report.team.primaryColor, '--team-secondary': report.team.secondaryColor } as React.CSSProperties}
          >
            <header>
              <span className="final-rank">{String(index + 1).padStart(2, '0')}</span>
              <TeamBadge team={report.team} size="small" />
              <div>
                <b>
                  {report.team.name}
                  {report.ownerName ? ` · ${report.ownerName}` : ''}
                </b>
                <small>
                  {report.squadComplete
                    ? 'MINIMUM MET'
                    : `SHORT ${report.team.minSquad - report.team.players.length} PLAYER${
                        report.team.minSquad - report.team.players.length === 1 ? '' : 'S'
                      }`}
                </small>
              </div>
              <strong>
                {report.averageRating}
                <small> AVG</small>
              </strong>
            </header>
            <div className="final-team-stats">
              <span>
                {report.team.players.length}/{report.team.maxSquad} players
              </span>
              <span>
                {report.overseasCount}/{report.team.maxOverseas} overseas
              </span>
              <span>{money(report.spend)} spent</span>
              <span>{money(report.team.remaining)} left</span>
            </div>
            <div className="final-roster">
              {report.team.players.length ? (
                report.team.players.map(player => (
                  <div key={player.id}>
                    <span>{player.initials}</span>
                    <b>{player.name}</b>
                    <small>{money(player.purchasePrice ?? 0)}</small>
                  </div>
                ))
              ) : (
                <p>No players acquired.</p>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

function CurrentSetRailSection({ state }: { state: RoomState }) {
  const currentSet = getCurrentSetInfo(state)
  const sets = getAuctionSets(state)
  const currentIndex = currentSet.label ? sets.findIndex(set => set.label === currentSet.label) : -1
  const following = currentIndex >= 0 ? sets[currentIndex + 1] : undefined
  // Alphabetical roster: teams can see exactly who is in the set, but the
  // random draw order for the remaining players stays unknown.
  const roster = [...currentSet.players].sort((a, b) => a.player.name.localeCompare(b.player.name))
  const visible = roster.slice(0, 12)
  return (
    <section className="rail-section next-set-section" aria-label="Current set players">
      <div className="rail-section-head">
        <h2>Current set</h2>
        {currentSet.label && (
          <span className="next-set-count">
            {currentSet.remainingCount} left · {currentSet.totalCount} total
          </span>
        )}
      </div>
      {currentSet.label ? (
        <>
          <p className="next-set-label">
            <b>Set {currentSet.label}</b>
            {currentSet.phaseLabel && <span> · {currentSet.phaseLabel}</span>}
          </p>
          {visible.map(entry => (
            <article className="next-set-row current-set-row" key={`${entry.index}-${entry.player.id}`}>
              <div>
                <b>{entry.player.name}</b>
                <span>
                  {entry.player.role} · {getPlayerSetLabel(entry.player)} · {entry.player.category}
                </span>
              </div>
              <strong className={entry.status === 'current' ? 'is-live' : ''}>
                {entry.status === 'current'
                  ? 'LIVE'
                  : entry.status === 'sold'
                    ? money(entry.price ?? entry.player.basePrice)
                    : entry.status === 'unsold'
                      ? 'UNSOLD'
                      : money(entry.player.basePrice)}
              </strong>
            </article>
          ))}
          {roster.length > visible.length && (
            <p className="rail-empty">+{roster.length - visible.length} more players in set {currentSet.label}</p>
          )}
          {following && (
            <p className="next-set-following">
              Then <b>Set {following.label}</b> ({following.phaseLabel} · {following.count} lots) — drawn at random
              when this set finishes.
            </p>
          )}
        </>
      ) : (
        <p className="rail-empty">No upcoming lots.</p>
      )}
    </section>
  )
}

function AuctionSetsRailSection({ state }: { state: RoomState }) {
  const sets = getAuctionSets(state)
  const activePlayer =
    state.phase === 'live' || state.phase === 'paused'
      ? getCurrentPlayer(state)
      : (getUpcomingPlayers(state, 1)[0]?.player ?? getCurrentPlayer(state))
  const activeIndex = activePlayer ? sets.findIndex(set => set.label === getPlayerSetLabel(activePlayer)) : -1

  return (
    <section className="rail-section sets-section" aria-label="Auction sets">
      <div className="rail-section-head">
        <h2>Auction sets</h2>
        <span className="next-set-count">
          {sets.length} sets · {state.players.length} lots
        </span>
      </div>
      <div className="set-chips">
        {sets.map((set, index) => (
          <span
            key={set.label}
            className={`set-chip ${index < activeIndex ? 'done' : ''} ${index === activeIndex ? 'current' : ''} ${
              index === activeIndex + 1 ? 'next' : ''
            }`}
            title={`${set.phaseLabel} · lots ${set.startLot}–${set.endLot}`}
          >
            <b>{set.label}</b>
            <small>{set.count}</small>
            {index < activeIndex && <Check size={11} />}
          </span>
        ))}
      </div>
      <p className="rail-empty">Sets run in order; the next player is drawn randomly from the current set.</p>
    </section>
  )
}

export function AuctionRoom({
  state,
  clientId,
  send,
  onLeave,
}: {
  state: RoomState
  clientId: string
  send: (msg: ClientMessage) => void
  onLeave: () => void
}) {
  const [mobileTab, setMobileTab] = useState<'stage' | 'upcoming' | 'teams' | 'feed'>('stage')
  const [openTeamId, setOpenTeamId] = useState<string | null>(null)
  const [allSquadsOpen, setAllSquadsOpen] = useState(false)
  const [allSquadsTab, setAllSquadsTab] = useState<'squads' | 'sold'>('squads')
  const [allSquadsTeam, setAllSquadsTeam] = useState('')
  const [shareNote, setShareNote] = useState<string | null>(null)
  const [hostSettingsOpen, setHostSettingsOpen] = useState(false)
  const [claimTeamId, setClaimTeamId] = useState('')

  const isHost = state.hostId === clientId
  const { theme, toggleTheme } = useTheme()
  const self = state.participants.find(p => p.id === clientId)
  const myTeam = state.teams.find(t => t.id === self?.teamId) ?? null
  const host = state.participants.find(p => p.id === state.hostId)

  const participantByTeam = useMemo(() => {
    const map = new Map<string, { name: string; connected: boolean; isSelf: boolean }>()
    for (const p of state.participants) {
      if (p.teamId) {
        map.set(p.teamId, { name: p.name, connected: p.connected, isSelf: p.id === clientId })
      }
    }
    return map
  }, [state.participants, clientId])

  const ownerNameByTeam = useMemo(() => {
    const map = new Map<string, string>()
    for (const [teamId, info] of participantByTeam.entries()) {
      map.set(teamId, info.name)
    }
    return map
  }, [participantByTeam])

  const orderedTeams = useMemo(() => {
    const claimed = state.teams.filter(t => participantByTeam.has(t.id))
    const unclaimed = state.teams.filter(t => !participantByTeam.has(t.id))
    const selfFirst = myTeam ? [myTeam, ...claimed.filter(t => t.id !== myTeam.id)] : claimed
    return [...selfFirst, ...unclaimed]
  }, [state.teams, participantByTeam, myTeam])

  const openClaimTeams = state.teams.filter(team => !participantByTeam.has(team.id))
  const selectedClaimTeamId = openClaimTeams.some(team => team.id === claimTeamId)
    ? claimTeamId
    : (openClaimTeams[0]?.id ?? '')
  const isLeadingMyTeam = Boolean(
    myTeam && (state.phase === 'live' || state.phase === 'paused') && state.leaderId === myTeam.id,
  )

  const player =
    state.phase === 'result'
      ? state.results[state.results.length - 1]?.player ?? null
      : getCurrentPlayer(state)
  const leader = getTeam(state, state.leaderId)
  const recent = useMemo(() => state.bidHistory.slice(-4).reverse(), [state.bidHistory])
  const clockPercent = state.maxSeconds ? (state.seconds / state.maxSeconds) * 100 : 0
  const callout = getCallout(state)
  const bidCheck = getBidEligibility(state, myTeam?.id ?? null)
  const canBid = bidCheck.allowed
  const nextAmount = nextBidAmount(state.currentBid, player?.basePrice ?? RULES.minPrice)
  const myMaxBid = myTeam ? getMaxBid(myTeam) : 0
  const myPassed = Boolean(myTeam && state.passedTeamIds.includes(myTeam.id))
  const canPass = Boolean(
    myTeam && state.phase === 'live' && !myPassed && state.leaderId !== myTeam.id,
  )
  const leadingColor = leader?.primaryColor ?? myTeam?.primaryColor ?? '#155b3b'
  const lastResult = state.phase === 'result' ? state.results[state.results.length - 1] : undefined
  const resultTeam = lastResult?.soldTo ? getTeam(state, lastResult.soldTo) : null
  const currentPrice = lastResult?.price ?? (state.currentBid || player?.basePrice || 0)
  const currentSetInfo = getCurrentSetInfo(state)
  const latestSales = state.results.filter(result => result.soldTo).slice(-6).reverse()
  const topBuys = state.results
    .filter(result => result.soldTo)
    .slice()
    .sort((a, b) => b.price - a.price)
    .slice(0, 3)

  const drawerTeam = state.teams.find(team => team.id === openTeamId) ?? null
  const openSquad = (teamId: string) => {
    setAllSquadsOpen(false)
    setOpenTeamId(teamId)
  }
  const openAllSquads = () => {
    setOpenTeamId(null)
    setAllSquadsTeam(myTeam?.id ?? orderedTeams[0]?.id ?? 'csk')
    setAllSquadsTab('squads')
    setAllSquadsOpen(true)
  }

  const shareInvite = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${state.roomCode}`
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Auction Arena Room ${state.roomCode}`,
          text: `Join our live IPL Auction Room! Code: ${state.roomCode}`,
          url: shareUrl,
        })
        return
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl)
      setShareNote('Invite link copied!')
    } catch {
      setShareNote(`Room code: ${state.roomCode}`)
    }
    window.setTimeout(() => setShareNote(null), 2200)
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) {
        return
      }
      if (event.key === 'Escape') {
        setOpenTeamId(null)
        setAllSquadsOpen(false)
        setHostSettingsOpen(false)
        return
      }
      if ((event.key === 't' || event.key === 'T') && myTeam) {
        setAllSquadsOpen(false)
        setOpenTeamId(current => (current === myTeam.id ? null : myTeam.id))
        return
      }
      if (event.key === 'a' || event.key === 'A') {
        setOpenTeamId(null)
        setAllSquadsOpen(value => !value)
        return
      }
      if (event.code === 'Space' && isHost) {
        event.preventDefault()
        if (state.phase === 'live' || state.phase === 'paused') send({ type: 'TOGGLE_PAUSE' })
        return
      }
      if (event.key === 'b' || event.key === 'B' || event.key === 'Enter') {
        if (canBid) send({ type: 'BID' })
        return
      }
      if (event.key === 'p' || event.key === 'P') {
        if (canPass) send({ type: 'PASS' })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [canBid, canPass, isHost, myTeam, send, state.phase])

  
  const hostSettingsDrawer = hostSettingsOpen && isHost ? (
    <>
      <button
        type="button"
        className="drawer-scrim"
        onClick={() => setHostSettingsOpen(false)}
        aria-label="Close auction settings"
      />
      <aside className="host-settings-drawer" aria-label="Auction settings">
        <div className="host-settings-head">
          <div>
            <span className="eyebrow">
              {isHost ? 'HOST CONTROLS · LIVE' : 'ROOM SETTINGS · READ-ONLY'}
            </span>
            <h2>Auction Settings</h2>
            <small>
              {isHost
                ? 'Clock, purse, pool size, retained prices and mode can all be changed now — changes apply immediately.'
                : 'These are the current room settings. Only the host can change them.'}
            </small>
          </div>
          <button
            type="button"
            className="overlay-close"
            onClick={() => setHostSettingsOpen(false)}
          >
            <X size={15} />
            Close
          </button>
        </div>
        <HostSettingsPanel state={state} isHost={isHost} send={send} variant="live" />
      </aside>
    </>
  ) : null

  if (state.phase === 'complete') {
    return (
      <div className="app-shell complete-shell">
        <header className="auction-topbar">
          <div className="topbar-left">
            <span className="brand-mark small">
              <Gavel size={14} />
            </span>
            <div className="topbar-room">
              <strong>ROOM {state.roomCode}</strong>
              <small>Auction complete</small>
            </div>
            <div className="topbar-actions">
              <button type="button" className="chip-button" onClick={openAllSquads}>
                <Users size={13} />
                <span>All Squads</span>
              </button>
              {isHost && (
                <button type="button" className="chip-button" onClick={() => setHostSettingsOpen(true)}>
                  <SlidersHorizontal size={13} />
                  <span>Settings</span>
                </button>
              )}
              <button
                type="button"
                className="icon-button"
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                onClick={toggleTheme}
              >
                {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              </button>
            </div>
          </div>
        </header>
        <AuctionFinalReport
          state={state}
          isHost={isHost}
          onReplay={() => send({ type: 'RESET' })}
          onLeave={onLeave}
        />
        {hostSettingsDrawer}
        {allSquadsOpen && (
          <AllSquadsOverlay
            teams={orderedTeams}
            ownerByTeam={ownerNameByTeam}
            results={state.results}
            activeTab={allSquadsTab}
            setActiveTab={setAllSquadsTab}
            selectedTeam={allSquadsTeam || orderedTeams[0]?.id || 'csk'}
            setSelectedTeam={setAllSquadsTeam}
            onClose={() => setAllSquadsOpen(false)}
          />
        )}
      </div>
    )
  }

  return (
    <div
      className="app-shell auction-shell"
      style={
        {
          '--team-accent': myTeam?.primaryColor ?? '#155b3b',
          '--team-secondary': myTeam?.secondaryColor ?? '#16181d',
        } as React.CSSProperties
      }
    >
      <header className="auction-topbar">
        <div className="topbar-row-primary">
          <div className="topbar-left">
            <button
              type="button"
              className="room-pill"
              onClick={shareInvite}
              title="Share room invite link"
              aria-label={`Share room ${state.roomCode} invite link`}
            >
              <Share2 size={14} />
              <span>{state.roomCode}</span>
            </button>
            <div className="auction-lot-label desktop-lot-label">
              <span>
                Lot {String(Math.min(state.phase === 'result' ? state.lotIndex : state.lotIndex + 1, state.players.length)).padStart(2, '0')}{' '}
                / {state.players.length}
              </span>
              <b>{player ? getPlayerSetLabel(player) : 'Draft'}</b>
            </div>
          </div>

          <div className="topbar-actions">
            {myTeam ? (
              <button type="button" className="my-purse-pill desktop-purse-pill" onClick={() => openSquad(myTeam.id)}>
                <TeamBadge team={myTeam} size="small" />
                <span>
                  <b>{moneyExact(myTeam.remaining)}</b>
                  <small>Max {moneyExact(myMaxBid)}</small>
                </span>
              </button>
            ) : (
              <span className="spectator-top-pill desktop-purse-pill">Spectator</span>
            )}

            <button type="button" className="icon-chip" onClick={openAllSquads} aria-label="All squads and sold log">
              <Users size={14} />
              <span className="desktop-only">Squads</span>
            </button>
            {isHost && (
              <button
                type="button"
                className="icon-chip"
                onClick={() => setHostSettingsOpen(true)}
                aria-label="Auction settings"
                title="Settings — clock, purse, pool and retained prices can be changed during the auction"
              >
                <SlidersHorizontal size={14} />
                <span className="desktop-only">Settings</span>
              </button>
            )}

            {isHost && (
              <>
                <button
                  type="button"
                  className="icon-button"
                  title={state.phase === 'paused' ? 'Resume auction' : 'Pause auction'}
                  aria-label={state.phase === 'paused' ? 'Resume auction' : 'Pause auction'}
                  onClick={() => send({ type: 'TOGGLE_PAUSE' })}
                >
                  {state.phase === 'paused' ? <Play size={14} /> : <Pause size={14} />}
                </button>
                <button
                  type="button"
                  className="icon-button"
                  title="Reset room to lobby"
                  aria-label="Reset room to lobby"
                  onClick={() => send({ type: 'RESET' })}
                >
                  <RotateCcw size={14} />
                </button>
              </>
            )}

            <button
              type="button"
              className="icon-button"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={toggleTheme}
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            {isHost && (
              <button type="button" className="icon-button" title="Leave room" aria-label="Leave room" onClick={onLeave}>
                <LogOut size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="topbar-row-mobile-meta">
          <div className="auction-lot-label">
            <span>
              Lot {String(Math.min(state.phase === 'result' ? state.lotIndex : state.lotIndex + 1, state.players.length)).padStart(2, '0')}{' '}
              / {state.players.length}
            </span>
            <b>{player ? getPlayerSetLabel(player) : 'Draft'}</b>
          </div>
          {myTeam ? (
            <button type="button" className="my-purse-pill" onClick={() => openSquad(myTeam.id)}>
              <TeamBadge team={myTeam} size="small" />
              <span>
                <b>{moneyExact(myTeam.remaining)}</b>
                <small>Max {moneyExact(myMaxBid)}</small>
              </span>
            </button>
          ) : (
            <span className="spectator-top-pill">Spectator</span>
          )}
        </div>
      </header>

      {!drawerTeam && !allSquadsOpen && !hostSettingsOpen && (
        <button
          type="button"
          className="scroll-to-player-btn"
          aria-label="Scroll to active player"
          title="Scroll to active player"
          onClick={() => {
            setMobileTab('stage')
            window.setTimeout(() => {
              document
                .querySelector('.player-stage-card')
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }, 60)
          }}
        >
          <ChevronDown />
        </button>
      )}

      {shareNote && (
        <div className="toast-banner" role="status">
          <Check size={15} />
          <span>{shareNote}</span>
        </div>
      )}

      <nav className="mobile-section-tabs auction-mobile-tabs" aria-label="Auction views">
        <button
          type="button"
          className={mobileTab === 'stage' ? 'active' : ''}
          onClick={() => setMobileTab('stage')}
        >
          <Gavel size={14} />
          <span>Stage</span>
        </button>
        <button
          type="button"
          className={mobileTab === 'teams' ? 'active' : ''}
          onClick={() => setMobileTab('teams')}
        >
          <Shield size={14} />
          <span>Teams ({participantByTeam.size})</span>
        </button>
        <button
          type="button"
          className={mobileTab === 'upcoming' ? 'active' : ''}
          onClick={() => setMobileTab('upcoming')}
          aria-label="Upcoming players in current set"
        >
          <ListOrdered size={14} />
          <span>Upcoming ({currentSetInfo.remainingCount})</span>
        </button>
        <button
          type="button"
          className={mobileTab === 'feed' ? 'active' : ''}
          onClick={() => setMobileTab('feed')}
        >
          <MessageSquare size={14} />
          <span>Feed ({state.results.length})</span>
        </button>
      </nav>

      <main className={`auction-layout ${mobileTab === 'upcoming' ? 'upcoming-active' : ''}`}>
        <aside className={`teams-board ${mobileTab === 'teams' ? 'mobile-visible' : ''}`} aria-label="Teams board">
          <header className="teams-board-title">
            <h2>Franchises</h2>
            <span>{participantByTeam.size} active</span>
          </header>
          {openClaimTeams.length > 0 && (
            <div className="claim-team-bar">
              <label>
                <span>{myTeam ? 'Switch to an open franchise' : 'Claim an open franchise'}</span>
                <select
                  aria-label="Open franchise to claim"
                  value={selectedClaimTeamId}
                  onChange={event => setClaimTeamId(event.target.value)}
                >
                  {openClaimTeams.map(team => (
                    <option key={team.id} value={team.id}>
                      {team.short} — {team.city}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={!selectedClaimTeamId || isLeadingMyTeam}
                title={isLeadingMyTeam ? 'You are leading the current lot — you cannot switch teams right now' : undefined}
                onClick={() => {
                  if (!selectedClaimTeamId) return
                  send({ type: 'SELECT_TEAM', teamId: selectedClaimTeamId })
                  setClaimTeamId('')
                }}
              >
                {myTeam ? 'Switch' : 'Claim'}
              </button>
              {myTeam && !isLeadingMyTeam && (
                <button
                  type="button"
                  className="text-link"
                  onClick={() => send({ type: 'SELECT_TEAM', teamId: null })}
                >
                  Release
                </button>
              )}
            </div>
          )}
          <div className="teams-board-list">
            {orderedTeams.map(team => {
              const owner = participantByTeam.get(team.id)
              const overseas = team.players.filter(isOverseasPlayer).length
              const disabled = Boolean(
                !owner ||
                  (player &&
                    (team.players.length >= team.maxSquad ||
                      (isOverseasPlayer(player) && overseas >= team.maxOverseas) ||
                      team.remaining < nextAmount)),
              )
              return (
                <TeamBoardRow
                  key={team.id}
                  team={team}
                  ownerName={owner?.name ?? null}
                  online={owner?.connected ?? false}
                  isSelf={owner?.isSelf ?? false}
                  leader={leader?.id === team.id}
                  passed={state.passedTeamIds.includes(team.id)}
                  disabled={disabled}
                  onSelect={() => openSquad(team.id)}
                />
              )
            })}
          </div>
          {myTeam && (
            <p className="minimum-squad-note">
              Need {Math.max(0, myTeam.minSquad - myTeam.players.length)} more players to reach {myTeam.minSquad}
            </p>
          )}
        </aside>

        <section className={`stage-column ${mobileTab === 'stage' ? 'mobile-visible' : ''}`} aria-label="Current lot">
          {player ? (
            <>
              <article
                className="player-stage-card"
                style={{ '--auction-color': leadingColor } as React.CSSProperties}
              >
                <div className="player-stage-top">
                  <PlayerMonogramCard player={player} teamColor={leadingColor} />
                  <div className="player-copy">
                    <div className="player-badges-row">
                      <span className={`category-chip ${categoryClass(player.category)}`}>{player.category}</span>
                      {state.secondChanceStarted && <span className="accelerated-chip">Accelerated</span>}
                    </div>
                    <h1>{player.name}</h1>
                    <div className="player-country">
                      <PlayerFlag player={player} />
                      <span>{player.country}</span>
                      <span className="role-label">{player.role === 'Unknown' ? 'Role unlisted' : player.role}</span>
                    </div>
                    <div className="player-hand-row">
                      <span>{player.batting !== '—' && player.batting !== 'Not listed' ? player.batting : 'Batting N/A'}</span>
                      <span>·</span>
                      <span>{player.bowling !== '—' && player.bowling !== 'Not listed' ? player.bowling : 'Bowling N/A'}</span>
                    </div>
                  </div>
                </div>

                <div className="stats-row">
                  <div>
                    <b>{money(player.basePrice)}</b>
                    <span>Base price</span>
                  </div>
                  <div>
                    <b>{player.matches ?? '--'}</b>
                    <span>Matches</span>
                  </div>
                  <div>
                    <b>{player.runs?.toLocaleString() ?? '--'}</b>
                    <span>Runs</span>
                  </div>
                  <div>
                    <b>{player.wickets || '--'}</b>
                    <span>Wickets</span>
                  </div>
                  <div>
                    <b>{player.rating ?? '--'}</b>
                    <span>Form</span>
                  </div>
                </div>
              </article>

              {state.phase === 'paused' && (
                <div className="stage-banner paused-banner" role="status">
                  <Pause size={14} />
                  <span>
                    Auction paused by {host?.name ?? 'host'}
                    {isHost ? ' — tap Play in the top bar to resume.' : '.'}
                  </span>
                </div>
              )}

              {state.phase === 'result' && lastResult && (
                <div className={`stage-banner ${lastResult.soldTo ? 'sold-banner' : 'unsold-banner'}`} role="status">
                  <Gavel size={14} />
                  <span>
                    {lastResult.soldTo && resultTeam
                      ? `SOLD to ${resultTeam.short} for ${moneyExact(lastResult.price)}`
                      : `${lastResult.player.name} went UNSOLD`}
                  </span>
                </div>
              )}

              <section className="bid-console" style={{ '--auction-color': leadingColor } as React.CSSProperties}>
                <div className="bid-console-top">
                  <div className="current-bid-block">
                    <span className="eyebrow">{state.phase === 'result' ? 'Hammer price' : 'Current bid'}</span>
                    <div className="bid-price-line">
                      <div key={lastResult ? `res-${state.hammer}` : `bid-${state.currentBid}`} className="bid-amount price-pop">
                        {moneyExact(currentPrice)}
                      </div>
                      <div className="bid-leader">
                        {lastResult?.soldTo && resultTeam ? (
                          <>
                            <TeamBadge team={resultTeam} size="small" />
                            <span>{resultTeam.short}</span>
                          </>
                        ) : state.leaderId && leader ? (
                          <>
                            <TeamBadge team={leader} size="small" />
                            <span>{leader.short} leads</span>
                          </>
                        ) : (
                          <>
                            <span className="unclaimed-dot" />
                            <span>Opening lot</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {isHost && (
                    <div className="timer-block">
                      <div className="timer-caption">
                        <span>{callout ?? (state.phase === 'live' ? 'Closing in' : state.phase === 'paused' ? 'Paused' : 'Settled')}</span>
                        <b>{state.phase === 'live' ? `${String(state.seconds).padStart(2, '0')}s` : '--'}</b>
                      </div>
                      <div className="timer-track">
                        <i
                          className={state.seconds < 5 ? 'urgent' : ''}
                          style={{ width: `${state.phase === 'live' ? clockPercent : 0}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {myTeam ? (
                  <div className="bid-actions">
                    <button
                      type="button"
                      className="primary-button bid-button"
                      disabled={!canBid}
                      onClick={() => send({ type: 'BID' })}
                    >
                      <ArrowUpRight size={20} />
                      <span>Bid {moneyExact(nextAmount)}</span>
                      {!canBid && bidCheck.reason && <small className="bid-reason">{bidCheck.reason}</small>}
                    </button>
                    <button
                      type="button"
                      className="secondary-button pass-button"
                      disabled={!canPass}
                      onClick={() => send({ type: 'PASS' })}
                    >
                      <ArrowDownRight size={16} />
                      <span>{myPassed ? 'Passed' : 'Pass'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="spectator-bid-banner">
                    <span>You joined as a spectator. Claim an open franchise from the Teams board to bid.</span>
                  </div>
                )}

                {myTeam && (
                  <div className="purse-after">
                    <span>Purse left: {moneyExact(myTeam.remaining)}</span>
                    <span>Max safe bid: {moneyExact(myMaxBid)}</span>
                  </div>
                )}

                {isHost && (
                  <div className="host-live-controls" aria-label="Host bidding clock quick controls">
                    <span className="host-live-controls-label">
                      <Clock3 size={14} />
                      Bid clock
                    </span>
                    <div className="clock-quick-presets" role="group" aria-label="Bidding clock preset">
                      {(['fast', 'standard', 'relaxed'] as const).map(preset => {
                        const cfg = CLOCK_PRESETS[preset]
                        const active =
                          state.clockSettings.preset === preset &&
                          state.clockSettings.openSeconds === cfg.openSeconds &&
                          state.clockSettings.bidSeconds === cfg.bidSeconds
                        return (
                          <button
                            key={preset}
                            type="button"
                            className={active ? 'active' : ''}
                            aria-pressed={active}
                            onClick={() => send({ type: 'CONFIGURE_CLOCK', settings: cfg })}
                          >
                            <b>{preset[0].toUpperCase() + preset.slice(1)}</b>
                            <small>{cfg.bidSeconds}s/bid</small>
                          </button>
                        )
                      })}
                    </div>
                    <button type="button" className="text-link" onClick={() => setHostSettingsOpen(true)}>
                      All settings
                    </button>
                  </div>
                )}
              </section>

              <div className="mobile-inline-bids">
                <span className="eyebrow">Recent bids</span>
                {recent.length ? (
                  <div className="inline-bid-chips">
                    {recent.map((entry, idx) => {
                      const t = getTeam(state, entry.teamId)
                      if (!t) return null
                      return (
                        <span key={`${entry.at}-${idx}`} className="inline-bid-chip">
                          <TeamBadge team={t} size="small" />
                          <b>{t.short}</b>
                          <small>{moneyExact(entry.amount)}</small>
                        </span>
                      )
                    })}
                  </div>
                ) : (
                  <span className="muted-line">No bids placed yet on this lot.</span>
                )}
              </div>

              <div className="desktop-chat-slot">
                <RoomChat messages={state.messages} teams={state.teams} onSend={text => send({ type: 'CHAT', text })} />
              </div>
            </>
          ) : (
            <section className="auction-complete">
              <Crown size={32} />
              <h2>Preparing next lot…</h2>
            </section>
          )}
        </section>

        <aside
          className={`auction-right-rail ${mobileTab === 'feed' || mobileTab === 'stage' ? 'mobile-visible' : ''}`}
          aria-label="Activity and sales"
        >
          <div className="mobile-feed-chat">
            <RoomChat messages={state.messages} teams={state.teams} onSend={text => send({ type: 'CHAT', text })} />
          </div>

          <section className="rail-section desktop-only-bids">
            <h2>Last 4 bids</h2>
            {recent.length ? (
              recent.map((entry, index) => {
                const team = getTeam(state, entry.teamId)
                return team ? (
                  <article className="rail-bid" key={`rail-${entry.at}-${index}`}>
                    <TeamBadge team={team} size="small" />
                    <div>
                      <b>{team.short}</b>
                      <span>{index === 0 ? 'Latest bid' : `${index} bids ago`}</span>
                    </div>
                    <strong>{moneyExact(entry.amount)}</strong>
                  </article>
                ) : null
              })
            ) : (
              <p className="rail-empty">No bids yet</p>
            )}
          </section>

          <section className="rail-section latest-sales">
            <div className="rail-section-head">
              <h2>Latest sales</h2>
              <button type="button" className="text-link" onClick={openAllSquads}>
                Full log
              </button>
            </div>
            {latestSales.length ? (
              latestSales.map((sale, index) => {
                const team = state.teams.find(candidate => candidate.id === sale.soldTo)
                return team ? (
                  <article className="latest-sale-row" key={`${sale.player.id}-${index}`}>
                    <TeamBadge team={team} size="small" />
                    <div>
                      <b>{sale.player.name}</b>
                      <span>{team.short}</span>
                    </div>
                    <strong>{moneyExact(sale.price)}</strong>
                  </article>
                ) : null
              })
            ) : (
              <p className="rail-empty">Sales appear after the hammer falls.</p>
            )}
          </section>

          <section className="rail-section top-buys">
            <h2>Top buys</h2>
            {topBuys.length ? (
              topBuys.map(sale => {
                const team = state.teams.find(candidate => candidate.id === sale.soldTo)
                return team ? (
                  <article className="latest-sale-row" key={`top-${sale.player.id}`}>
                    <TeamBadge team={team} size="small" />
                    <div>
                      <b>{sale.player.name}</b>
                      <span>{team.short}</span>
                    </div>
                    <strong>{moneyExact(sale.price)}</strong>
                  </article>
                ) : null
              })
            ) : (
              <p className="rail-empty">Top buys appear after the hammer falls.</p>
            )}
          </section>

          {myTeam && (
            <button type="button" className="rail-my-squad" onClick={() => openSquad(myTeam.id)}>
              <span>My Squad ({myTeam.players.length})</span>
              <kbd>T</kbd>
            </button>
          )}
        </aside>

        <section
          className={`upcoming-column ${mobileTab === 'upcoming' ? 'mobile-visible' : ''}`}
          aria-label="Upcoming players in current set"
        >
          <CurrentSetRailSection state={state} />
          <AuctionSetsRailSection state={state} />
        </section>
      </main>

      {hostSettingsDrawer}

      {(drawerTeam || allSquadsOpen) && (
        <>
          {drawerTeam && (
            <SquadDrawer
              team={drawerTeam}
              ownerName={ownerNameByTeam.get(drawerTeam.id)}
              onClose={() => setOpenTeamId(null)}
            />
          )}
          {allSquadsOpen && (
            <AllSquadsOverlay
              teams={orderedTeams}
              ownerByTeam={ownerNameByTeam}
              results={state.results}
              activeTab={allSquadsTab}
              setActiveTab={setAllSquadsTab}
              selectedTeam={allSquadsTeam || orderedTeams[0]?.id || 'csk'}
              setSelectedTeam={setAllSquadsTeam}
              onClose={() => setAllSquadsOpen(false)}
            />
          )}
          <StickyBidBar
            price={currentPrice}
            nextAmount={nextAmount}
            isHost={isHost}
            seconds={state.seconds}
            callout={callout}
            clockPercent={clockPercent}
            leaderColor={leadingColor}
            canBid={canBid}
            canPass={canPass}
            hasTeam={Boolean(myTeam)}
            onBid={() => send({ type: 'BID' })}
            onPass={() => send({ type: 'PASS' })}
          />
        </>
      )}
    </div>
  )
}
