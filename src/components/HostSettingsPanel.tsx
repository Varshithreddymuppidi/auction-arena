import { useEffect, useState } from 'react'
import { Clock3, Lock } from 'lucide-react'
import { CLOCK_PRESETS, RULES } from '../data/teams.ts'
import {
  IPL_2027,
  MINIMUM_SCRATCH_PURSE,
  RETAINED_PRICE_FLOOR,
  getEstimatedRetainedBasePrice,
} from '../data/ipl2027.ts'
import type {
  AuctionMode,
  ClientMessage,
  ClockPreset,
  PurseSettings,
  RetainedPriceSettings,
  RoomState,
} from '../domain/types.ts'
import { getAuctionSets } from '../domain/auction.ts'
import { money } from './Badges.tsx'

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
          onKeyDown={event => {
            if (event.key === 'Enter') event.currentTarget.blur()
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
          onKeyDown={event => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <small>Cr</small>
      </div>
    </label>
  )
}

function ClockSecondsInput({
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
        <input
          id={id}
          type="number"
          min={3}
          max={60}
          step={1}
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onBlur={() => {
            const amount = Number(draft)
            if (Number.isFinite(amount) && amount >= 3 && amount <= 60) {
              onCommit(Math.round(amount))
            } else {
              setDraft(String(value))
            }
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <small>s</small>
      </div>
    </label>
  )
}

export function HostSettingsPanel({
  state,
  isHost,
  send,
  variant = 'lobby',
  section = 'all',
}: {
  state: RoomState
  isHost: boolean
  send: (msg: ClientMessage) => void
  variant?: 'lobby' | 'live'
  section?: 'all' | 'auction' | 'timer'
}) {
  const [retainedFilter, setRetainedFilter] = useState('')
  const host = state.participants.find(p => p.id === state.hostId)
  const isLive = variant === 'live'
  const showAuctionSettings = section === 'all' || section === 'auction'
  const showTimerSettings = section === 'all' || section === 'timer'

  const commitPurse = (next: PurseSettings) => send({ type: 'CONFIGURE_PURSE', settings: next })
  const commitRetained = (next: RetainedPriceSettings) =>
    send({ type: 'CONFIGURE_RETAINED_PRICES', settings: next })
  const setMode = (mode: AuctionMode) => {
    if (mode !== state.mode) send({ type: 'SET_MODE', mode })
  }
  const setClock = (preset: ClockPreset) => send({ type: 'CONFIGURE_CLOCK', settings: CLOCK_PRESETS[preset] })
  const setClockSeconds = (patch: Partial<{ openSeconds: number; bidSeconds: number }>) =>
    send({ type: 'CONFIGURE_CLOCK', settings: { ...state.clockSettings, ...patch } })

  const filteredRetained = IPL_2027.retainedPlayers.filter(player =>
    player.name.toLowerCase().includes(retainedFilter.trim().toLowerCase()),
  )
  const idPrefix = variant

  return (
    <div className="settings-stack">
      {!isHost && (
        <div className="guest-lock-note">
          <Lock size={15} />
          <span>Only {host?.name ?? 'the host'} can modify room settings{isLive ? ' during the auction' : ''}.</span>
        </div>
      )}

      {showAuctionSettings && (
        <>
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
        {isLive && (
          <small className="setting-note">Switching mode resets the room to the lobby and clears all bids/results.</small>
        )}
      </div>
        </>
      )}

      {showTimerSettings && <div className="setting-block">
        <label className="setting-label">
          <Clock3 size={14} />
          <span>Bidding Clock</span>
        </label>
        <div className="option-cards three-col">
          {(['fast', 'standard', 'relaxed'] as const).map(preset => {
            const cfg = CLOCK_PRESETS[preset]
            const isExact =
              state.clockSettings.openSeconds === cfg.openSeconds &&
              state.clockSettings.bidSeconds === cfg.bidSeconds
            return (
              <button
                type="button"
                key={preset}
                disabled={!isHost}
                className={state.clockSettings.preset === preset && isExact ? 'active' : ''}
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
        {isHost ? (
          <div className="clock-seconds-inputs">
            <ClockSecondsInput
              id={`${idPrefix}-open-seconds`}
              label="Open time per lot"
              value={state.clockSettings.openSeconds}
              onCommit={value => setClockSeconds({ openSeconds: value })}
            />
            <ClockSecondsInput
              id={`${idPrefix}-bid-seconds`}
              label="Time after each bid"
              value={state.clockSettings.bidSeconds}
              onCommit={value => setClockSeconds({ bidSeconds: value })}
            />
          </div>
        ) : (
          <div className="readonly-summary">
            <span>
              {state.clockSettings.openSeconds}s open · {state.clockSettings.bidSeconds}s per bid
            </span>
          </div>
        )}
        {isLive && (
          <small className="setting-note">
            Applies immediately: the current countdown shifts by the same amount, and every later lot uses the new times.
          </small>
        )}
      </div>}

      {showAuctionSettings && <>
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
            {isLive && (
              <small className="setting-note">
                Changing pool size mid-auction rebuilds only the lots that have not started yet.
              </small>
            )}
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
                          onClick={() => commitPurse({ ...state.purseSettings, mode: 'common', commonPurse: amount })}
                        >
                          ₹{amount} Cr
                        </button>
                      ))}
                    </div>
                    <PurseInput
                      id={`${idPrefix}-common-purse`}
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
                        id={`${idPrefix}-purse-${team.id}`}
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
                {isLive && (
                  <small className="setting-note">
                    Money already spent stays spent — each purse&apos;s remaining balance moves by the same amount.
                  </small>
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
                  id={`${idPrefix}-retained-floor`}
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
                          id={`ret-${idPrefix}-${player.id}`}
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
                {isLive && (
                  <small className="setting-note">
                    Re-prices only retained lots that have not started yet — the current lot keeps its base price.
                  </small>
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
            Official 2027 purses (₹8.75–47.45 Cr), retained squads, and 282 auction-listed players are locked. Switch
            to Start From Scratch to edit purses, pool size, and retained prices.
          </span>
        </div>
      )}

      <div className="rules-compact-summary">
        <span>Squad {RULES.minSquad}–{RULES.maxSquad}</span>
        <span>Max {RULES.maxOverseas} overseas</span>
        <span>Base min ₹{RULES.minPrice} Cr</span>
        <span>
          {getAuctionSets(state).length} sets · {state.players.length} lots in pool
        </span>
      </div>
      </>}
    </div>
  )
}
