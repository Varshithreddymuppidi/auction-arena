import { Check, ClipboardList, Gavel } from 'lucide-react'
import type { ClientMessage, RoomState, Team } from '../domain/types.ts'
import { TeamBadge } from './Badges.tsx'
import { AuctionSettingsSummary } from './AuctionSettingsSummary.tsx'
import { FranchisePicker } from './FranchisePicker.tsx'
import { HostSettingsPanel } from './HostSettingsPanel.tsx'

export type HostSetupStep = 'franchise' | 'auction' | 'timer' | 'review'

export function HostSetupSteps({
  step,
  state,
  clientId,
  selectedTeam,
  send,
  onSelectFranchise,
  onEditStep,
}: {
  step: HostSetupStep
  state: RoomState
  clientId: string
  selectedTeam: Team | null
  send: (message: ClientMessage) => void
  onSelectFranchise: (teamId: string | null) => void
  onEditStep: (step: HostSetupStep) => void
}) {
  if (step === 'franchise') {
    return (
      <section className="setup-step-section">
        <header className="panel-heading">
          <div><span className="eyebrow">AVAILABLE IPL FRANCHISES</span><h2>Select one team</h2></div>
          <span className="panel-badge">Live availability</span>
        </header>
        <FranchisePicker state={state} clientId={clientId} onSelect={onSelectFranchise} />
      </section>
    )
  }

  if (step === 'auction') {
    return (
      <section className="setup-step-section">
        <header className="panel-heading">
          <div><span className="eyebrow">STEP 3 · HOST SETTINGS</span><h2>Auction format & rules</h2></div>
          {selectedTeam && <span className="panel-badge host-badge">{selectedTeam.short} selected</span>}
        </header>
        <HostSettingsPanel state={state} isHost send={send} variant="lobby" section="auction" />
      </section>
    )
  }

  if (step === 'timer') {
    return (
      <section className="setup-step-section">
        <header className="panel-heading">
          <div><span className="eyebrow">STEP 4 · BIDDING CLOCK</span><h2>Choose the pace</h2></div>
          <span className="panel-badge">Host editable</span>
        </header>
        <div className="timer-step-note">
          <Gavel size={18} />
          <p>Each lot opens with the selected opening clock. After every valid bid, the per-bid timer resets using your chosen duration.</p>
        </div>
        <HostSettingsPanel state={state} isHost send={send} variant="lobby" section="timer" />
      </section>
    )
  }

  return (
    <section className="setup-step-section">
      <header className="panel-heading">
        <div><span className="eyebrow">STEP 5 · REVIEW</span><h2>Final room configuration</h2></div>
        <span className="panel-badge">Synchronized</span>
      </header>
      <div className="review-identity-card">
        {selectedTeam ? <TeamBadge team={selectedTeam} size="normal" /> : <ClipboardList size={20} />}
        <div>
          <strong>{selectedTeam?.name ?? 'Choose a franchise to continue'}</strong>
          <small>Your host franchise is reserved for this room.</small>
        </div>
        <Check size={18} />
      </div>
      <AuctionSettingsSummary state={state} />
      <div className="review-edit-actions">
        <button type="button" className="text-link" onClick={() => onEditStep('franchise')}>Edit franchise</button>
        <button type="button" className="text-link" onClick={() => onEditStep('auction')}>Edit auction settings</button>
        <button type="button" className="text-link" onClick={() => onEditStep('timer')}>Edit timer</button>
      </div>
    </section>
  )
}
