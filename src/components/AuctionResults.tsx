import { BarChart3, LogOut, RotateCcw } from 'lucide-react'
import { RULES } from '../data/teams.ts'
import { getAuctionAnalytics } from '../domain/auction.ts'
import type { RoomState } from '../domain/types.ts'
import { money, TeamBadge } from './Badges.tsx'
import RankMeme from './RankMeme.tsx'

export default function AuctionFinalReport({
  state,
  myTeamId,
  isHost,
  onReplay,
  onLeave,
}: {
  state: RoomState
  myTeamId?: string
  isHost: boolean
  onReplay: () => void
  onLeave: () => void
}) {
  const analytics = getAuctionAnalytics(state)
  const leader = analytics.teams.find(report => report.team.players.length > 0)

  return (
    <section className="final-report" aria-label="Final auction summary">
      <RankMeme reports={analytics.teams} myTeamId={myTeamId} />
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
