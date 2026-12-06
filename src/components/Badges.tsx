import type { CSSProperties } from 'react'
import type { Player, Team } from '../domain/types.ts'

export const money = (n: number) => `₹${n.toFixed(n % 1 ? 2 : 0)} Cr`
export const moneyExact = (n: number) => `₹${n.toFixed(2)} Cr`
export const roleShort = (role: string) =>
  ({ Batter: 'BAT', Bowler: 'BOWL', 'All-rounder': 'AR', 'WK-Batter': 'WK', Unknown: 'PLY' }[role] ?? role)
export const categoryClass = (category: string) => category.toLowerCase().replace(/ /g, '-')

export function TeamBadge({ team, size = 'normal' }: { team: Team; size?: 'small' | 'normal' | 'large' }) {
  return (
    <span
      className={`team-logo ${size}`}
      style={{ '--team': team.primaryColor, '--team-secondary': team.secondaryColor } as CSSProperties}
      aria-hidden="true"
    >
      <b>{team.short}</b>
    </span>
  )
}

export function PlayerFlag({ player }: { player: Player }) {
  if (player.countryCode === 'wi') {
    return (
      <span className="wi-badge" aria-label="West Indies">
        WI
      </span>
    )
  }
  if (player.countryCode === 'xx') {
    return (
      <span className="country-unknown" aria-label="International">
        INTL
      </span>
    )
  }
  return <span className={`fi fi-${player.countryCode} player-flag`} role="img" aria-label={`${player.country} flag`} />
}

/**
 * Phase 1 player identity emblem (no player photos).
 * Uses initials, role code, country flag, and team/category accent colour.
 */
export function PlayerMonogramCard({
  player,
  teamColor,
  compact = false,
}: {
  player: Player
  teamColor: string
  compact?: boolean
}) {
  return (
    <div
      className={`player-monogram ${compact ? 'compact' : ''}`}
      style={{ '--accent-color': teamColor } as CSSProperties}
      aria-hidden="true"
    >
      <span className="player-monogram-role">{roleShort(player.role)}</span>
      <strong>{player.initials}</strong>
      <span className="player-monogram-flag">
        <PlayerFlag player={player} />
      </span>
    </div>
  )
}
