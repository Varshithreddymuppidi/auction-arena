import { useState } from 'react'
import { Shield, X } from 'lucide-react'
import { getPlayerSetLabel, isOverseasPlayer } from '../domain/auction.ts'
import type { LotResult, Player, Team } from '../domain/types.ts'
import { PlayerFlag, PlayerMonogramCard, TeamBadge, moneyExact, roleShort } from './Badges.tsx'

export function SquadPanel({ team, ownerName }: { team: Team; ownerName?: string | null }) {
  const [sort, setSort] = useState<'price' | 'role'>('price')
  const roles = ['WK-Batter', 'Batter', 'Bowler', 'All-rounder']
  const counts = roles.map(role => team.players.filter(p => p.role === role).length)
  const overseasCount = team.players.filter(isOverseasPlayer).length
  const players = team.players
    .slice()
    .sort((a, b) =>
      sort === 'price'
        ? (b.purchasePrice ?? 0) - (a.purchasePrice ?? 0)
        : roleShort(a.role).localeCompare(roleShort(b.role)) || (b.purchasePrice ?? 0) - (a.purchasePrice ?? 0),
    )
  const spent = team.players.reduce((total, p) => total + (p.purchasePrice ?? 0), 0)

  return (
    <section className="squad-panel">
      <div className="squad-drawer-heading">
        <TeamBadge team={team} size="large" />
        <div>
          <span>
            {team.name}
            {ownerName ? ` · ${ownerName}` : ' · Unclaimed'}
          </span>
          <h2>{team.short} Squad</h2>
        </div>
      </div>

      <div className="squad-totals">
        <span>
          Purse left <b>{moneyExact(team.remaining)}</b>
        </span>
        <span>
          Spent <b>{moneyExact(spent)}</b>
        </span>
        <span>
          Overseas <b>{overseasCount}/{team.maxOverseas}</b>
        </span>
        <span>
          Slots to {team.minSquad} <b>{Math.max(0, team.minSquad - team.players.length)}</b>
        </span>
      </div>

      <div className="role-grid">
        {roles.map((role, i) => (
          <div className="role-cell" key={role}>
            <span>{roleShort(role)}</span>
            <b>{counts[i]}</b>
          </div>
        ))}
      </div>

      <label className="squad-sort">
        <span>Sort players</span>
        <select value={sort} onChange={event => setSort(event.target.value as 'price' | 'role')}>
          <option value="price">Price paid</option>
          <option value="role">Role</option>
        </select>
      </label>

      <div className="squad-list">
        {players.length ? (
          players.map(player => (
            <article className="squad-player" key={player.id}>
              <PlayerMonogramCard player={player} teamColor={team.primaryColor} compact />
              <div className="squad-player-copy">
                <b>{player.name}</b>
                <small>
                  <PlayerFlag player={player} />
                  <span>
                    {player.country} · {player.role}
                  </span>
                </small>
              </div>
              <strong>
                {player.basePriceSource === 'retained-contract' && <small>Retained</small>}
                {moneyExact(player.purchasePrice ?? player.basePrice)}
              </strong>
            </article>
          ))
        ) : (
          <div className="empty-squad">
            <Shield size={14} />
            <span>No players signed yet.</span>
          </div>
        )}
      </div>
    </section>
  )
}

export function SquadDrawer({
  team,
  ownerName,
  onClose,
}: {
  team: Team
  ownerName?: string | null
  onClose: () => void
}) {
  return (
    <>
      <button type="button" className="drawer-scrim" onClick={onClose} aria-label="Close team squad" />
      <aside className="team-squad-drawer" aria-label={`${team.name} squad`}>
        <div className="drawer-top">
          <button className="overlay-close" type="button" onClick={onClose}>
            <X size={18} />
            <span>Close</span>
          </button>
        </div>
        <SquadPanel key={team.id} team={team} ownerName={ownerName} />
      </aside>
    </>
  )
}

type SaleFilters = { team: string; role: string; category: string; overseas: 'all' | 'overseas' | 'domestic' }

export function AllSquadsOverlay({
  teams,
  ownerByTeam,
  results,
  activeTab,
  setActiveTab,
  selectedTeam,
  setSelectedTeam,
  onClose,
}: {
  teams: Team[]
  ownerByTeam: Map<string, string>
  results: LotResult[]
  activeTab: 'squads' | 'sold'
  setActiveTab: (tab: 'squads' | 'sold') => void
  selectedTeam: string
  setSelectedTeam: (team: string) => void
  onClose: () => void
}) {
  const [filters, setFilters] = useState<SaleFilters>({
    team: 'all',
    role: 'all',
    category: 'all',
    overseas: 'all',
  })
  const sales = results.filter(result => result.soldTo).slice().reverse()
  const highest = sales.reduce<number>((max, result) => Math.max(max, result.price), 0)
  const filtered = sales.filter(result => {
    const player = result.player
    return (
      (filters.team === 'all' || result.soldTo === filters.team) &&
      (filters.role === 'all' || player.role === filters.role) &&
      (filters.category === 'all' || player.category === filters.category) &&
      (filters.overseas === 'all' || (filters.overseas === 'overseas') === isOverseasPlayer(player))
    )
  })
  const setName = (player: Player) => getPlayerSetLabel(player)

  return (
    <div className="all-squads-overlay" role="dialog" aria-modal="true" aria-label="All squads and sold log">
      <header className="overlay-header">
        <div>
          <span className="eyebrow">Auction overview</span>
          <h2>Squads & Sold Log</h2>
        </div>
        <button className="overlay-close" type="button" onClick={onClose}>
          <X size={18} />
          <span>Close</span>
        </button>
      </header>

      <nav className="overlay-tabs" aria-label="Auction overview tabs">
        <button type="button" className={activeTab === 'squads' ? 'active' : ''} onClick={() => setActiveTab('squads')}>
          Squads
        </button>
        <button type="button" className={activeTab === 'sold' ? 'active' : ''} onClick={() => setActiveTab('sold')}>
          Sold log ({sales.length})
        </button>
      </nav>

      {activeTab === 'squads' ? (
        <>
          <nav className="squad-team-tabs" aria-label="Choose franchise">
            {teams.map(team => (
              <button
                type="button"
                key={team.id}
                className={selectedTeam === team.id ? 'active' : ''}
                style={{ '--team': team.primaryColor } as React.CSSProperties}
                onClick={() => setSelectedTeam(team.id)}
              >
                <TeamBadge team={team} size="small" />
                <span>{team.short}</span>
              </button>
            ))}
          </nav>
          <div className="all-squads-roster">
            {teams
              .filter(team => team.id === selectedTeam)
              .map(team => (
                <SquadPanel key={team.id} team={team} ownerName={ownerByTeam.get(team.id)} />
              ))}
          </div>
        </>
      ) : (
        <>
          <div className="sold-log-filters">
            <label>
              <span>Team</span>
              <select
                value={filters.team}
                onChange={event => setFilters(current => ({ ...current, team: event.target.value }))}
              >
                <option value="all">All teams</option>
                {teams.map(team => (
                  <option key={team.id} value={team.id}>
                    {team.short}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Role</span>
              <select
                value={filters.role}
                onChange={event => setFilters(current => ({ ...current, role: event.target.value }))}
              >
                <option value="all">All roles</option>
                {['Batter', 'Bowler', 'All-rounder', 'WK-Batter', 'Unknown'].map(role => (
                  <option key={role}>{role}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Category</span>
              <select
                value={filters.category}
                onChange={event => setFilters(current => ({ ...current, category: event.target.value }))}
              >
                <option value="all">All categories</option>
                {['Capped Indian', 'Uncapped Indian', 'Capped Overseas', 'Uncapped Overseas', 'Retained squad'].map(
                  category => (
                    <option key={category}>{category}</option>
                  ),
                )}
              </select>
            </label>
            <label>
              <span>Origin</span>
              <select
                value={filters.overseas}
                onChange={event =>
                  setFilters(current => ({ ...current, overseas: event.target.value as SaleFilters['overseas'] }))
                }
              >
                <option value="all">All players</option>
                <option value="overseas">Overseas</option>
                <option value="domestic">Domestic</option>
              </select>
            </label>
          </div>
          <div className="sold-log-list">
            {filtered.length ? (
              filtered.map((sale, index) => {
                const team = teams.find(candidate => candidate.id === sale.soldTo)
                if (!team) return null
                const isHighest = sale.price === highest
                return (
                  <article
                    key={`${sale.player.id}-${index}`}
                    className={`sold-log-row ${isHighest ? 'most-expensive' : ''}`}
                  >
                    <PlayerMonogramCard player={sale.player} teamColor={team.primaryColor} compact />
                    <div className="sold-log-copy">
                      <b>{sale.player.name}</b>
                      <span>
                        <PlayerFlag player={sale.player} /> {sale.player.country} · {sale.player.role}
                      </span>
                      <small>{setName(sale.player)}</small>
                    </div>
                    <TeamBadge team={team} size="small" />
                    <strong>
                      {moneyExact(sale.price)}
                      {isHighest && <small>Highest</small>}
                    </strong>
                  </article>
                )
              })
            ) : (
              <p className="sold-log-empty">No sales match these filters.</p>
            )}
          </div>
        </>
      )}
    </div>
  )
}
