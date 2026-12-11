import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Crown, Gavel, LogOut, Moon, Play, Share2, SlidersHorizontal, Sun, Users } from 'lucide-react'
import type { ClientMessage, RoomState } from '../domain/types.ts'
import { TeamBadge } from './Badges.tsx'
import { AuctionRulesSummary, AuctionSettingsSummary } from './AuctionSettingsSummary.tsx'
import { FranchisePicker } from './FranchisePicker.tsx'
import { HostSettingsPanel } from './HostSettingsPanel.tsx'
import { HOST_LOBBY_STEPS, LobbyProgress, PLAYER_LOBBY_STEPS } from './LobbyProgress.tsx'
import { useTheme } from '../hooks/useTheme.ts'

type WaitingTab = 'players' | 'settings' | 'rules'

export function SharedWaitingLobby({
  state,
  clientId,
  send,
  onLeave,
}: {
  state: RoomState
  clientId: string
  send: (message: ClientMessage) => void
  onLeave: () => void
}) {
  const [activeTab, setActiveTab] = useState<WaitingTab>('players')
  const [copyNote, setCopyNote] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const startLock = useRef(false)
  const startTimeout = useRef<number | null>(null)
  const isHost = state.hostId === clientId
  const host = state.participants.find(participant => participant.id === state.hostId)
  const self = state.participants.find(participant => participant.id === clientId)
  const myTeam = state.teams.find(team => team.id === self?.teamId)
  const onlineCount = state.participants.filter(participant => participant.connected).length
  const claimedCount = state.participants.filter(participant => participant.teamId).length
  const shareUrl = `${window.location.origin}${window.location.pathname}?room=${state.roomCode}`

  useEffect(() => {
    if (state.phase !== 'lobby') {
      startLock.current = false
      setStarting(false)
      if (startTimeout.current !== null) window.clearTimeout(startTimeout.current)
      startTimeout.current = null
    }
    return () => {
      if (startTimeout.current !== null) window.clearTimeout(startTimeout.current)
    }
  }, [state.phase])

  const copyText = async (value: string, successLabel: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopyNote(successLabel)
    } catch {
      setCopyNote(`Copy unavailable · room code ${state.roomCode}`)
    }
    window.setTimeout(() => setCopyNote(null), 2200)
  }

  const shareInvite = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Join Auction Arena Room ${state.roomCode}`,
          text: `Join my IPL Auction Room! Code: ${state.roomCode}`,
          url: shareUrl,
        })
        return
      } catch {
        // Clipboard fallback below.
      }
    }
    await copyText(shareUrl, 'Invite link copied!')
  }

  const startAuction = () => {
    if (!isHost || !myTeam || startLock.current || state.players.length === 0) return
    startLock.current = true
    setStarting(true)
    send({ type: 'START' })
    startTimeout.current = window.setTimeout(() => {
      startLock.current = false
      setStarting(false)
      startTimeout.current = null
    }, 2500)
  }

  const { theme, toggleTheme } = useTheme()

  return (
    <div className="lobby-shell waiting-lobby-shell">
      <header className="lobby-topbar">
        <div className="lobby-brand">
          <span className="brand-mark small"><Gavel size={14} /></span>
          <div>
            <strong>ROOM {state.roomCode}</strong>
            <small>{isHost ? 'Host control room' : `Hosted by ${host?.name ?? 'Host'}`}</small>
          </div>
        </div>
        <div className="lobby-share-actions">
          <button
            type="button"
            className="chip-button"
            onClick={() => copyText(state.roomCode, 'Room code copied!')}
            aria-label={`Copy room code ${state.roomCode}`}
          >
            <Copy size={14} /><span>{state.roomCode}</span>
          </button>
          <button type="button" className="chip-button primary-chip" onClick={shareInvite}>
            <Share2 size={14} /><span>Invite</span>
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button type="button" className="icon-button" onClick={onLeave} title="Leave room" aria-label="Leave room">
            <LogOut size={14} />
          </button>
        </div>
      </header>

      {copyNote && <div className="toast-banner" role="status"><Check size={13} /><span>{copyNote}</span></div>}

      <section className="waiting-room-banner">
        <div>
          <span className="eyebrow">{isHost ? 'AUCTION CONTROL ROOM' : 'AUCTION LOBBY'}</span>
          <h1>{isHost ? 'Room is ready when you are' : 'You’re in the auction room'}</h1>
          <p>
            {isHost
              ? `${onlineCount} of ${state.participants.length} participants online · review teams and start when ready.`
              : `Waiting for ${host?.name ?? 'the host'} to start the auction.`}
          </p>
        </div>
        <div className="waiting-room-stats" aria-label="Room status">
          <span><Users size={15} /> {state.participants.length} joined</span>
          <span>{claimedCount}/{state.teams.length} franchises claimed</span>
        </div>
      </section>

      <LobbyProgress steps={isHost ? HOST_LOBBY_STEPS : PLAYER_LOBBY_STEPS} activeStep="waiting" />

      <nav className="lobby-nav-tabs" aria-label="Waiting room sections">
        {(['players', 'settings', 'rules'] as const).map(tab => {
          const Icon = tab === 'players' ? Users : tab === 'settings' ? SlidersHorizontal : Gavel
          const label = tab[0].toUpperCase() + tab.slice(1)
          return (
            <button
              key={tab}
              type="button"
              className={activeTab === tab ? 'active' : ''}
              aria-current={activeTab === tab ? 'page' : undefined}
              onClick={() => setActiveTab(tab)}
            >
              <Icon size={17} /><span>{label}</span>
              {tab === 'players' && <small>{state.participants.length}</small>}
            </button>
          )
        })}
      </nav>

      <main className="waiting-lobby-content">
        {activeTab === 'players' && (
          <section className="waiting-lobby-panel lobby-flow-step" key="players">
            <header className="panel-heading">
              <div>
                <span className="eyebrow">PLAYERS & FRANCHISES</span>
                <h2>Room roster</h2>
              </div>
              <span className="panel-badge">{onlineCount} online</span>
            </header>

            <div className="waiting-participant-grid">
              {state.participants.map(participant => {
                const team = state.teams.find(item => item.id === participant.teamId)
                return (
                  <article
                    className={`waiting-participant-card ${participant.id === clientId ? 'is-me' : ''} ${participant.connected ? '' : 'offline'}`}
                    key={participant.id}
                  >
                    <span className={`presence-dot ${participant.connected ? 'on' : 'off'}`} aria-label={participant.connected ? 'Online' : 'Offline'} />
                    <div className="waiting-participant-avatar" aria-hidden="true">{participant.name.slice(0, 1).toUpperCase()}</div>
                    <div className="waiting-participant-copy">
                      <strong>{participant.name}{participant.id === clientId ? ' · You' : ''}</strong>
                      <small>{participant.connected ? 'Online' : 'Offline'}{participant.teamId ? ' · Franchise claimed' : ' · Selecting franchise'}</small>
                    </div>
                    {participant.isHost && <span className="host-badge"><Crown size={12} /> HOST</span>}
                    {team && <TeamBadge team={team} size="small" />}
                  </article>
                )
              })}
            </div>

            <div className="waiting-franchise-heading">
              <div>
                <span className="eyebrow">LIVE AVAILABILITY</span>
                <h3>Franchise selection</h3>
              </div>
              <small>Selections update for everyone in real time</small>
            </div>
            <FranchisePicker
              state={state}
              clientId={clientId}
              onSelect={teamId => send({ type: 'SELECT_TEAM', teamId })}
            />
          </section>
        )}

        {activeTab === 'settings' && (
          <section className="waiting-lobby-panel lobby-flow-step" key="settings">
            <header className="panel-heading">
              <div>
                <span className="eyebrow">{isHost ? 'HOST SETTINGS' : 'READ-ONLY ROOM BRIEFING'}</span>
                <h2>{isHost ? 'Auction configuration' : 'Auction settings'}</h2>
              </div>
              <span className={`panel-badge ${isHost ? 'host-badge' : ''}`}>{isHost ? 'Editable' : 'Read-only'}</span>
            </header>
            {isHost
              ? <HostSettingsPanel state={state} isHost send={send} variant="lobby" />
              : <AuctionSettingsSummary state={state} />}
          </section>
        )}

        {activeTab === 'rules' && (
          <section className="waiting-lobby-panel lobby-flow-step" key="rules">
            <header className="panel-heading">
              <div><span className="eyebrow">OFFICIAL AUCTION RULES</span><h2>Squad & bidding rules</h2></div>
              <span className="panel-badge">Same for every franchise</span>
            </header>
            <AuctionRulesSummary />
            <p className="lobby-rules-note">
              These limits come from the existing auction rules. Unclaimed franchises remain vacant and do not place bids.
            </p>
          </section>
        )}
      </main>

      <footer className="lobby-footer-bar waiting-lobby-footer">
        <div className="lobby-footer-status">
          <strong>{myTeam ? `${myTeam.short} selected` : isHost ? 'Select your franchise' : 'Choose a franchise'}</strong>
          <span>
            {isHost
              ? 'Room settings remain editable until the auction begins.'
              : `Waiting for ${host?.name ?? 'the host'} · ${onlineCount} online`}
          </span>
        </div>
        {isHost ? (
          <button
            type="button"
            className="primary-cta start-cta"
            disabled={!myTeam || state.players.length === 0 || starting}
            onClick={startAuction}
          >
            <Play size={16} fill="currentColor" />
            <span>{starting ? 'Starting…' : 'Start Auction'}</span>
          </button>
        ) : (
          <div className="waiting-pill"><span>Waiting for host to start…</span></div>
        )}
      </footer>
    </div>
  )
}
