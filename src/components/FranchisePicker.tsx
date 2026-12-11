import type { CSSProperties } from 'react'
import { Check, Lock } from 'lucide-react'
import { isOverseasPlayer } from '../domain/auction.ts'
import type { RoomState } from '../domain/types.ts'
import { TeamBadge, money } from './Badges.tsx'

export function FranchisePicker({
  state,
  clientId,
  onSelect,
  readOnly = false,
}: {
  state: RoomState
  clientId: string
  onSelect: (teamId: string | null) => void
  readOnly?: boolean
}) {
  const ownerByTeam = new Map(
    state.participants.filter(participant => participant.teamId).map(participant => [participant.teamId!, participant]),
  )
  const self = state.participants.find(participant => participant.id === clientId)
  const myTeam = state.teams.find(team => team.id === self?.teamId) ?? null

  return (
    <div className="franchise-picker">
      <div className="franchise-grid">
        {state.teams.map(team => {
          const owner = ownerByTeam.get(team.id)
          const isMine = owner?.id === clientId
          const takenByOther = Boolean(owner && !isMine)
          return (
            <button
              type="button"
              key={team.id}
              disabled={takenByOther || readOnly}
              onClick={() => onSelect(isMine ? null : team.id)}
              className={`franchise-card ${isMine ? 'mine' : ''} ${takenByOther ? 'taken' : ''} ${readOnly ? 'read-only' : ''}`}
              style={{ '--team': team.primaryColor, '--team-secondary': team.secondaryColor } as CSSProperties}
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
                    <><Check size={14} /> Selected</>
                  ) : owner ? (
                    <><Lock size={13} /> {owner.name}{owner.isHost ? ' · Host' : ''}</>
                  ) : (
                    'Available'
                  )}
                </span>
              </div>
              <div className="franchise-card-meta">
                <span>Purse: {money(team.purse)}</span>
                <span>
                  {state.mode === 'mini-2027'
                    ? `${team.players.length} retained · ${team.maxSquad - team.players.length} open`
                    : `${team.players.length} / ${team.maxSquad} squad`}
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
              <b>Your franchise · {myTeam.name}</b>
              <small>
                {money(myTeam.purse)} purse · {myTeam.players.length}/{myTeam.maxSquad} squad ·{' '}
                {myTeam.players.filter(isOverseasPlayer).length}/{myTeam.maxOverseas} overseas
              </small>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
