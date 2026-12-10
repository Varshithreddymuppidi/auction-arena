import { useState } from 'react'
import {
  Check,
  Copy,
  Crown,
  Gavel,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  Play,
  Share2,
  Shield,
  SlidersHorizontal,
  Sun,
  Users,
} from 'lucide-react'
import { isOverseasPlayer } from '../domain/auction.ts'
import type { ClientMessage, RoomState } from '../domain/types.ts'
import { TeamBadge, money } from './Badges.tsx'
import { RoomChat } from './RoomChat.tsx'
import { HostSettingsPanel } from './HostSettingsPanel.tsx'
import { useTheme } from '../hooks/useTheme.ts'

export function LobbyScreen({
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
  const [mobileTab, setMobileTab] = useState<'teams' | 'settings' | 'chat'>('teams')
  const [copyNote, setCopyNote] = useState<string | null>(null)

  const isHost = state.hostId === clientId
  const host = state.participants.find(p => p.id === state.hostId)
  const { theme, toggleTheme } = useTheme()
  const self = state.participants.find(p => p.id === clientId)
  const myTeam = state.teams.find(t => t.id === self?.teamId) ?? null
  const claimedCount = state.participants.filter(p => Boolean(p.teamId)).length
  const ownerByTeam = new Map(
    state.participants.filter(p => p.teamId).map(p => [p.teamId!, p]),
  )

  const shareUrl = `${window.location.origin}${window.location.pathname}?room=${state.roomCode}`

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopyNote(label)
      window.setTimeout(() => setCopyNote(null), 2200)
    } catch {
      setCopyNote('Copy failed — share code ' + state.roomCode)
      window.setTimeout(() => setCopyNote(null), 2500)
    }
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
        // Fallback to clipboard copy
      }
    }
    await copyText(shareUrl, 'Invite link copied!')
  }


  return (
    <div className="lobby-shell">
      <header className="lobby-topbar">
        <div className="lobby-brand">
          <span className="brand-mark small">
            <Gavel size={14} />
          </span>
          <div>
            <strong>ROOM {state.roomCode}</strong>
            <small>{isHost ? 'You are Host' : `Hosted by ${host?.name ?? 'Host'}`}</small>
          </div>
        </div>

                <div className="lobby-share-actions">
          <button
            type="button"
            className="chip-button"
            onClick={() => copyText(state.roomCode, 'Room code copied!')}
            aria-label={`Copy room code ${state.roomCode}`}
          >
            <Copy size={13} />
            <span>{state.roomCode}</span>
          </button>
          <button type="button" className="chip-button primary-chip" onClick={shareInvite}>
            <Share2 size={13} />
            <span>Share</span>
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

      {copyNote && (
        <div className="toast-banner" role="status">
          <Check size={13} />
          <span>{copyNote}</span>
        </div>
      )}

      <section className="participants-strip" aria-label="Managers in room">
        <div className="strip-label">
          <Users size={13} />
          <span>{state.participants.length} online</span>
        </div>
        <div className="participant-pills">
          {state.participants.map(p => {
            const team = state.teams.find(t => t.id === p.teamId)
            return (
              <span
                key={p.id}
                className={`participant-pill ${p.id === clientId ? 'is-me' : ''} ${p.connected ? '' : 'offline'}`}
              >
                <i className={`presence-dot ${p.connected ? 'on' : 'off'}`} aria-hidden="true" />
                {p.isHost && <Crown size={11} className="host-crown" aria-label="Host" />}
                <b>{p.name}</b>
                <small>{team ? team.short : 'Picking'}</small>
              </span>
            )
          })}
        </div>
      </section>

      <nav className="mobile-section-tabs" aria-label="Lobby sections">
        <button
          type="button"
          className={mobileTab === 'teams' ? 'active' : ''}
          onClick={() => setMobileTab('teams')}
        >
          <Shield size={14} />
          <span>Franchises ({claimedCount}/10)</span>
        </button>
        <button
          type="button"
          className={mobileTab === 'settings' ? 'active' : ''}
          onClick={() => setMobileTab('settings')}
        >
          <SlidersHorizontal size={14} />
          <span>Settings</span>
        </button>
        <button
          type="button"
          className={mobileTab === 'chat' ? 'active' : ''}
          onClick={() => setMobileTab('chat')}
        >
          <MessageSquare size={14} />
          <span>Chat ({state.messages.filter(m => m.type === 'chat').length})</span>
        </button>
      </nav>

      <main className="lobby-workspace">
        <section className={`lobby-panel lobby-teams-panel ${mobileTab === 'teams' ? 'mobile-visible' : ''}`}>
          <header className="panel-heading">
            <div>
              <span className="eyebrow">HUMAN FRANCHISES · NO AI BIDDERS</span>
              <h2>Claim Your Franchise</h2>
            </div>
            <span className="panel-badge">{claimedCount} claimed</span>
          </header>

          <div className="franchise-grid">
            {state.teams.map(team => {
              const owner = ownerByTeam.get(team.id)
              const isMine = owner?.id === clientId
              const takenByOther = Boolean(owner && !isMine)
              return (
                <button
                  type="button"
                  key={team.id}
                  disabled={takenByOther}
                  onClick={() => send({ type: 'SELECT_TEAM', teamId: isMine ? null : team.id })}
                  className={`franchise-card ${isMine ? 'mine' : ''} ${takenByOther ? 'taken' : ''}`}
                  style={{ '--team': team.primaryColor, '--team-secondary': team.secondaryColor } as React.CSSProperties}
                  aria-pressed={isMine}
                >
                  <div className="franchise-card-top">
                    <TeamBadge team={team} size="normal" />
                    <div className="franchise-title">
                      <b>{team.short}</b>
                      <small>{team.city}</small>
                    </div>
                    <span className="franchise-status">
                      {isMine ? (
                        <>
                          <Check size={14} /> You
                        </>
                      ) : owner ? (
                        <>
                          <Lock size={13} /> {owner.name}
                        </>
                      ) : (
                        'Open'
                      )}
                    </span>
                  </div>
                  <div className="franchise-card-meta">
                    <span>Purse: {money(team.purse)}</span>
                    <span>
                      {state.mode === 'mini-2027'
                        ? `${team.players.length} retained · ${team.maxSquad - team.players.length} open`
                        : '0 / 25 squad'}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>

          {myTeam && (
            <div className="selected-team-summary">
              <div className="selected-team-header">
                <TeamBadge team={myTeam} size="small" />
                <div>
                  <b>{myTeam.name}</b>
                  <small>
                    {money(myTeam.purse)} purse · {myTeam.players.length}/{myTeam.maxSquad} squad ·{' '}
                    {myTeam.players.filter(isOverseasPlayer).length}/{myTeam.maxOverseas} overseas
                  </small>
                </div>
              </div>
              {state.mode === 'mini-2027' && myTeam.players.length > 0 && (
                <div className="retained-chips">
                  {myTeam.players.slice(0, 8).map(p => (
                    <span key={p.id}>
                      {p.name} ({money(p.purchasePrice ?? 0)})
                    </span>
                  ))}
                  {myTeam.players.length > 8 && <span>+{myTeam.players.length - 8} more</span>}
                </div>
              )}
            </div>
          )}
        </section>

        <section className={`lobby-panel lobby-settings-panel ${mobileTab === 'settings' ? 'mobile-visible' : ''}`}>
          <header className="panel-heading">
            <div>
              <span className="eyebrow">{isHost ? 'HOST CONTROLS' : 'READ-ONLY ROOM RULES'}</span>
              <h2>Auction Settings</h2>
            </div>
            <span className={`panel-badge ${isHost ? 'host-badge' : ''}`}>
              {isHost ? 'Host Editable' : 'Host Only'}
            </span>
          </header>

          <HostSettingsPanel state={state} isHost={isHost} send={send} variant="lobby" />
        </section>

        <section className={`lobby-panel lobby-chat-panel ${mobileTab === 'chat' ? 'mobile-visible' : ''}`}>
          <RoomChat
            messages={state.messages}
            teams={state.teams}
            onSend={text => send({ type: 'CHAT', text })}
            compact
          />
        </section>
      </main>

      <footer className="lobby-footer-bar">
        <div className="lobby-footer-status">
          <strong>{myTeam ? `${myTeam.short} claimed` : 'Pick a franchise above'}</strong>
          <span>
            {claimedCount === 0
              ? 'Claim at least 1 franchise to start'
              : `${claimedCount} franchise${claimedCount === 1 ? '' : 's'} ready`}
          </span>
        </div>
        {isHost ? (
          <button
            type="button"
            className="primary-cta start-cta"
            disabled={claimedCount === 0}
            onClick={() => send({ type: 'START' })}
          >
            <Play size={16} fill="currentColor" />
            <span>Start Auction</span>
          </button>
        ) : (
          <div className="waiting-pill">
            <span>Waiting for {host?.name ?? 'host'} to start…</span>
          </div>
        )}
      </footer>
    </div>
  )
}
