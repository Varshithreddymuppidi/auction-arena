import { Check, ClipboardList } from 'lucide-react'
import type { RoomState, Team } from '../domain/types.ts'
import { TeamBadge } from './Badges.tsx'
import { AuctionSettingsSummary } from './AuctionSettingsSummary.tsx'
import { FranchisePicker } from './FranchisePicker.tsx'

export type PlayerJoinStep = 'name' | 'franchise' | 'review'

export function PlayerJoinSteps({
  step,
  state,
  clientId,
  displayName,
  selectedTeam,
  onDisplayNameChange,
  onSelectFranchise,
}: {
  step: PlayerJoinStep
  state: RoomState
  clientId: string
  displayName: string
  selectedTeam: Team | null
  onDisplayNameChange: (name: string) => void
  onSelectFranchise: (teamId: string | null) => void
}) {
  const self = state.participants.find(participant => participant.id === clientId)

  if (step === 'name') {
    return (
      <section className="setup-step-section name-step-section">
        <header className="panel-heading">
          <div><span className="eyebrow">STEP 2 · PLAYER PROFILE</span><h2>Choose your display name</h2></div>
          <span className="panel-badge">Up to 24 characters</span>
        </header>
        <label className="field-group">
          <span>Player display name</span>
          <input
            type="text"
            maxLength={24}
            autoComplete="nickname"
            autoFocus
            value={displayName}
            onChange={event => onDisplayNameChange(event.target.value)}
            placeholder="e.g. Arjun"
          />
        </label>
        <p className="name-step-note">Your name is shared with this room and preserved when you reconnect.</p>
      </section>
    )
  }

  if (step === 'franchise') {
    return (
      <section className="setup-step-section">
        <header className="panel-heading">
          <div><span className="eyebrow">STEP 3 · AVAILABLE IPL FRANCHISES</span><h2>Select one team</h2></div>
          <span className="panel-badge">Live availability</span>
        </header>
        <FranchisePicker state={state} clientId={clientId} onSelect={onSelectFranchise} />
      </section>
    )
  }

  return (
    <section className="setup-step-section">
      <header className="panel-heading">
        <div><span className="eyebrow">STEP 4 · REVIEW</span><h2>Your room details</h2></div>
        <span className="panel-badge">Read-only rules</span>
      </header>
      <div className="review-identity-card">
        {selectedTeam ? <TeamBadge team={selectedTeam} size="normal" /> : <ClipboardList size={20} />}
        <div>
          <strong>{selectedTeam?.name ?? 'Choose a franchise to continue'}</strong>
          <small>{displayName.trim() || self?.name || 'Player'} · Room {state.roomCode}</small>
        </div>
        <Check size={18} />
      </div>
      <AuctionSettingsSummary state={state} />
    </section>
  )
}
