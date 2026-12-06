import { useEffect, useState } from 'react'
import {
  Check,
  Clock3,
  Copy,
  Crown,
  Gavel,
  Lock,
  LogOut,
  MessageSquare,
  Play,
  Share2,
  Shield,
  SlidersHorizontal,
  Users,
} from 'lucide-react'
import { CLOCK_PRESETS, RULES } from '../data/teams.ts'
import { IPL_2027, MINIMUM_SCRATCH_PURSE, RETAINED_PRICE_FLOOR, getEstimatedRetainedBasePrice } from '../data/ipl2027.ts'
import { isOverseasPlayer } from '../domain/auction.ts'
import type {
  AuctionMode,
  ClientMessage,
  ClockPreset,
  PurseSettings,
  RetainedPriceSettings,
  RoomState,
} from '../domain/types.ts'
import { TeamBadge, money } from './Badges.tsx'
import { RoomChat } from './RoomChat.tsx'

function PurseInput({
  id,
  label,
  value,
  onCommit,
}: {
  id: string
  label: string
  value: number
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])

  return (
    <label className="purse-input" htmlFor={id}>
      <span>{label}</span>
      <div>
        <b>₹</b>
        <input
          id={id}
          type="number"
          min={MINIMUM_SCRATCH_PURSE}
          max={180}
          step={5}
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onBlur={() => {
            const amount = Number(draft)
            if (Number.isFinite(amount) && amount >= MINIMUM_SCRATCH_PURSE && amount <= 180) {
              onCommit(Math.max(100, Math.min(180, Math.round(amount / 5) * 5)))
            } else {
              setDraft(String(value))
            }
          }}
        />
        <small>Cr</small>
      </div>
    </label>
  )
}

function RetainedPriceInput({
  id,
  label,
  value,
  onCommit,
}: {
  id: string
  label: string
  value: number
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])

  return (
    <label className="retained-price-input" htmlFor={id}>
      <span>{label}</span>
      <div>
        <b>₹</b>
        <input
          id={id}
          type="number"
          min={RETAINED_PRICE_FLOOR}
          max={2}
          step={0.05}
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onBlur={() => {
            const amount = Number(draft)
            if (Number.isFinite(amount) && amount >= RETAINED_PRICE_FLOOR && amount <= 2) {
              onCommit(Math.round(amount * 100) / 100)
            } else {
              setDraft(String(value))
            }
          }}
        />
        <small>Cr</small>
      </div>
    </label>
  )
}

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
  const [retainedFilter, setRetainedFilter] = useState('')

  const isHost = state.hostId === clientId
  const host = state.participants.find(p => p.id === state.hostId)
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

  const commitPurse = (next: PurseSettings) => send({ type: 'CONFIGURE_PURSE', settings: next })
  const commitRetained = (next: RetainedPriceSettings) => send({ type: 'CONFIGURE_RETAINED_PRICES', settings: next })
  const setMode = (mode: AuctionMode) => send({ type: 'SET_MODE', mode })
  const setClock = (preset: ClockPreset) => send({ type: 'CONFIGURE_CLOCK', settings: CLOCK_PRESETS[preset] })

  const filteredRetained = IPL_2027.retainedPlayers.filter(player =>
    player.name.toLowerCase().includes(retainedFilter.trim().toLowerCase()),
  )

  return (
    <div className="lobby-shell">
      <header className="lobby-topbar">
        <div className="lobby-brand">
          <span className="brand-mark small">
            <Gavel size={16} />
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
            <Copy size={15} />
            <span>{state.roomCode}</span>
          </button>
          <button type="button" className="chip-button primary-chip" onClick={shareInvite}>
            <Share2 size={15} />
            <span>Share</span>
          </button>
          <button type="button" className="icon-button" onClick={onLeave} title="Leave room" aria-label="Leave room">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {copyNote && (
        <div className="toast-banner" role="status">
          <Check size={15} />
          <span>{copyNote}</span>
        </div>
      )}

      <section className="participants-strip" aria-label="Managers in room">
        <div className="strip-label">
          <Users size={15} />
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
                {p.isHost && <Crown size={13} className="host-crown" aria-label="Host" />}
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
          <Shield size={16} />
          <span>Franchises ({claimedCount}/10)</span>
        </button>
        <button
          type="button"
          className={mobileTab === 'settings' ? 'active' : ''}
          onClick={() => setMobileTab('settings')}
        >
          <SlidersHorizontal size={16} />
          <span>Settings</span>
        </button>
        <button
          type="button"
          className={mobileTab === 'chat' ? 'active' : ''}
          onClick={() => setMobileTab('chat')}
        >
          <MessageSquare size={16} />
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

          {!isHost && (
            <div className="guest-lock-note">
              <Lock size={15} />
              <span>Only {host?.name ?? 'the host'} can modify room settings and start the auction.</span>
            </div>
          )}

          <div className="settings-stack">
            <div className="setting-block">
              <label className="setting-label">Auction Mode</label>
              <div className="option-cards two-col">
                <button
                  type="button"
                  disabled={!isHost}
                  className={state.mode === 'scratch' ? 'active' : ''}
                  onClick={() => setMode('scratch')}
                >
                  <b>Start From Scratch</b>
                  <small>466 players · Empty squads · Custom purses</small>
                </button>
                <button
                  type="button"
                  disabled={!isHost}
                  className={state.mode === 'mini-2027' ? 'active' : ''}
                  onClick={() => setMode('mini-2027')}
                >
                  <b>Mini Auction 2027</b>
                  <small>282 listed players · 184 retained cores</small>
                </button>
              </div>
            </div>

            <div className="setting-block">
              <label className="setting-label">
                <Clock3 size={14} />
                <span>Bidding Clock</span>
              </label>
              <div className="option-cards three-col">
                {(['fast', 'standard', 'relaxed'] as const).map(preset => {
                  const cfg = CLOCK_PRESETS[preset]
                  return (
                    <button
                      type="button"
                      key={preset}
                      disabled={!isHost}
                      className={state.clockSettings.preset === preset ? 'active' : ''}
                      onClick={() => setClock(preset)}
                    >
                      <b>{preset[0].toUpperCase() + preset.slice(1)}</b>
                      <small>
                        {cfg.openSeconds}s open · {cfg.bidSeconds}s bid
                      </small>
                    </button>
                  )
                })}
              </div>
            </div>

            {state.mode === 'scratch' ? (
              <>
                <div className="setting-block">
                  <label className="setting-label">Pool Size</label>
                  <div className="option-cards three-col">
                    {(
                      [
                        ['quick', 'Quick', '100 lots'],
                        ['standard', 'Standard', '200 lots'],
                        ['full', 'Full Pool', '466 lots'],
                      ] as const
                    ).map(([value, title, detail]) => (
                      <button
                        type="button"
                        key={value}
                        disabled={!isHost}
                        className={state.purseSettings.auctionLength === value ? 'active' : ''}
                        onClick={() => commitPurse({ ...state.purseSettings, auctionLength: value })}
                      >
                        <b>{title}</b>
                        <small>{detail}</small>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-block">
                  <label className="setting-label">Franchise Purse</label>
                  {isHost ? (
                    <>
                      <div className="purse-mode" role="group" aria-label="Purse mode">
                        <button
                          type="button"
                          className={state.purseSettings.mode === 'common' ? 'active' : ''}
                          onClick={() => commitPurse({ ...state.purseSettings, mode: 'common' })}
                        >
                          Common Purse
                        </button>
                        <button
                          type="button"
                          className={state.purseSettings.mode === 'individual' ? 'active' : ''}
                          onClick={() => commitPurse({ ...state.purseSettings, mode: 'individual' })}
                        >
                          Individual
                        </button>
                      </div>

                      {state.purseSettings.mode === 'common' ? (
                        <>
                          <div className="purse-presets">
                            {[100, 120, 140, 160, 180].map(amount => (
                              <button
                                type="button"
                                key={amount}
                                className={state.purseSettings.commonPurse === amount ? 'active' : ''}
                                onClick={() =>
                                  commitPurse({ ...state.purseSettings, mode: 'common', commonPurse: amount })
                                }
                              >
                                ₹{amount} Cr
                              </button>
                            ))}
                          </div>
                          <PurseInput
                            id="lobby-common-purse"
                            label="Common purse per franchise"
                            value={state.purseSettings.commonPurse}
                            onCommit={value => commitPurse({ ...state.purseSettings, commonPurse: value })}
                          />
                        </>
                      ) : (
                        <div className="individual-purses">
                          {state.teams.map(team => (
                            <PurseInput
                              key={team.id}
                              id={`lobby-purse-${team.id}`}
                              label={`${team.short} · ${team.city}`}
                              value={state.purseSettings.teamPurses[team.id] ?? state.purseSettings.commonPurse}
                              onCommit={value =>
                                commitPurse({
                                  ...state.purseSettings,
                                  teamPurses: { ...state.purseSettings.teamPurses, [team.id]: value },
                                })
                              }
                            />
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="readonly-summary">
                      <span>
                        {state.purseSettings.mode === 'common'
                          ? `Common purse: ${money(state.purseSettings.commonPurse)} per team`
                          : 'Individual custom purses configured by host'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="setting-block">
                  <label className="setting-label">Retained Players Starting Price</label>
                  {isHost ? (
                    <>
                      <div className="purse-mode">
                        <button
                          type="button"
                          className={state.retainedPriceSettings.mode === 'default' ? 'active' : ''}
                          onClick={() => commitRetained({ ...state.retainedPriceSettings, mode: 'default' })}
                        >
                          Player Estimates
                        </button>
                        <button
                          type="button"
                          className={state.retainedPriceSettings.mode === 'manual' ? 'active' : ''}
                          onClick={() => commitRetained({ ...state.retainedPriceSettings, mode: 'manual' })}
                        >
                          Manual Override
                        </button>
                      </div>
                      <RetainedPriceInput
                        id="lobby-retained-floor"
                        label="Minimum starting-price floor"
                        value={state.retainedPriceSettings.defaultPrice}
                        onCommit={value => commitRetained({ ...state.retainedPriceSettings, defaultPrice: value })}
                      />
                      {state.retainedPriceSettings.mode === 'manual' && (
                        <>
                          <input
                            type="search"
                            className="search-input"
                            placeholder="Filter 184 retained players…"
                            value={retainedFilter}
                            onChange={event => setRetainedFilter(event.target.value)}
                          />
                          <div className="retained-manual-list">
                            {filteredRetained.slice(0, 40).map(player => (
                              <RetainedPriceInput
                                key={player.id}
                                id={`ret-${player.id}`}
                                label={`${IPL_2027.franchises.find(f => f.id === player.teamId)?.short} · ${player.name}`}
                                value={
                                  state.retainedPriceSettings.prices[player.id] ??
                                  getEstimatedRetainedBasePrice(player.id)
                                }
                                onCommit={value =>
                                  commitRetained({
                                    ...state.retainedPriceSettings,
                                    prices: { ...state.retainedPriceSettings.prices, [player.id]: value },
                                  })
                                }
                              />
                            ))}
                          </div>
                        </>
                      )}
                    </>
                  ) : (
                    <div className="readonly-summary">
                      <span>
                        Floor {money(state.retainedPriceSettings.defaultPrice)} ·{' '}
                        {state.retainedPriceSettings.mode === 'manual' ? 'Manual overrides' : 'Estimated valuations'}
                      </span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="readonly-summary">
                <span>
                  Official 2027 purses (₹8.75–47.45 Cr), retained squads, and 282 auction-listed players are locked.
                </span>
              </div>
            )}

            <div className="rules-compact-summary">
              <span>Squad {RULES.minSquad}–{RULES.maxSquad}</span>
              <span>Max {RULES.maxOverseas} overseas</span>
              <span>Base min ₹{RULES.minPrice} Cr</span>
              <span>{state.players.length} lots in pool</span>
            </div>
          </div>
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
            <Play size={18} fill="currentColor" />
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
