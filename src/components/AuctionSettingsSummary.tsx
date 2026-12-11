import { CLOCK_PRESETS } from '../data/teams.ts'
import { MINIMUM_SCRATCH_PURSE } from '../data/ipl2027.ts'
import { getAuctionSets } from '../domain/auction.ts'
import { RULES } from '../domain/rules.ts'
import type { RoomState } from '../domain/types.ts'
import { money } from './Badges.tsx'

export function AuctionRulesSummary() {
  return (
    <section className="auction-summary-card rules-summary-card">
      <span className="eyebrow">SQUAD & BIDDING RULES</span>
      <div className="rules-compact-summary">
        <span>Squad {RULES.minSquad}–{RULES.maxSquad}</span>
        <span>Max {RULES.maxOverseas} overseas</span>
        <span>Minimum bid {money(RULES.minPrice)}</span>
        {RULES.bidLadder.map(step => (
          <span key={step.below}>
            {money(step.increment)} increments{Number.isFinite(step.below) ? ` below ${money(step.below)}` : ' above'}
          </span>
        ))}
      </div>
      <p>Franchise eligibility and bid increments follow the existing auction rules.</p>
    </section>
  )
}

export function AuctionSettingsSummary({ state }: { state: RoomState }) {
  const presetName = state.clockSettings.preset[0].toUpperCase() + state.clockSettings.preset.slice(1)
  const preset = CLOCK_PRESETS[state.clockSettings.preset]
  const usesCustomClock =
    preset.openSeconds !== state.clockSettings.openSeconds || preset.bidSeconds !== state.clockSettings.bidSeconds
  const poolName = state.mode === 'mini-2027'
    ? 'Official IPL 2027 auction pool'
    : `${state.purseSettings.auctionLength[0].toUpperCase()}${state.purseSettings.auctionLength.slice(1)} pool`
  const sets = getAuctionSets(state)

  return (
    <div className="auction-summary-grid" aria-label="Auction configuration summary">
      <section className="auction-summary-card">
        <span className="eyebrow">AUCTION FORMAT</span>
        <strong>{state.mode === 'mini-2027' ? 'Mini Auction 2027' : 'Start From Scratch'}</strong>
        <p>{poolName} · {state.players.length} lots · {sets.length} auction sets</p>
      </section>

      <section className="auction-summary-card">
        <span className="eyebrow">FRANCHISE PURSES</span>
        {state.mode === 'scratch' && state.purseSettings.mode === 'common' ? (
          <strong>{money(state.purseSettings.commonPurse)} per franchise</strong>
        ) : (
          <div className="summary-team-purses">
            {state.teams.map(team => (
              <span key={team.id}>{team.short} {money(team.purse)}</span>
            ))}
          </div>
        )}
        <p>
          {state.mode === 'mini-2027'
            ? 'Official retained squads and purse values'
            : `${state.purseSettings.mode} purse · supported range ${money(MINIMUM_SCRATCH_PURSE)}–${money(180)}`}
        </p>
      </section>

      {state.mode === 'scratch' && (
        <section className="auction-summary-card">
          <span className="eyebrow">RETAINED PLAYER PRICING</span>
          <strong>{state.retainedPriceSettings.mode === 'manual' ? 'Manual overrides' : 'Estimated valuations'}</strong>
          <p>
            Starting price floor {money(state.retainedPriceSettings.defaultPrice)}
            {state.retainedPriceSettings.mode === 'manual'
              ? ` · ${Object.keys(state.retainedPriceSettings.prices).length} player overrides`
              : ''}
          </p>
        </section>
      )}

      <section className="auction-summary-card">
        <span className="eyebrow">BIDDING TIMER</span>
        <strong>{presetName}{usesCustomClock ? ' · Custom duration' : ''}</strong>
        <p>{state.clockSettings.openSeconds}s to open · {state.clockSettings.bidSeconds}s after each bid</p>
      </section>

      <AuctionRulesSummary />
    </div>
  )
}
