import { useState } from 'react'
import { ArrowLeft, ArrowRight, Gavel, LogOut, Users } from 'lucide-react'
import type { ClientMessage, RoomState } from '../domain/types.ts'
import { HostSetupSteps } from './HostSetupSteps.tsx'
import { HOST_LOBBY_STEPS, LobbyProgress, PLAYER_LOBBY_STEPS } from './LobbyProgress.tsx'
import { PlayerJoinSteps } from './PlayerJoinSteps.tsx'
import { SharedWaitingLobby } from './SharedWaitingLobby.tsx'

type HostStep = 'franchise' | 'auction' | 'timer' | 'review' | 'waiting'
type PlayerStep = 'name' | 'franchise' | 'review' | 'waiting'

export function LobbyScreen({
  state,
  clientId,
  send,
  onLeave,
  onSavePlayerName,
}: {
  state: RoomState
  clientId: string
  send: (message: ClientMessage) => void
  onLeave: () => void
  onSavePlayerName: (name: string) => void
}) {
  const isHost = state.hostId === clientId
  const self = state.participants.find(participant => participant.id === clientId)
  const [hostStep, setHostStep] = useState<HostStep>('franchise')
  const [playerStep, setPlayerStep] = useState<PlayerStep>('name')
  const [displayName, setDisplayName] = useState(self?.name ?? '')
  const step = isHost ? hostStep : playerStep
  const progress = isHost ? HOST_LOBBY_STEPS : PLAYER_LOBBY_STEPS
  const selectedTeam = state.teams.find(team => team.id === self?.teamId) ?? null
  const host = state.participants.find(participant => participant.id === state.hostId)

  const setStep = (nextStep: HostStep | PlayerStep) => {
    if (isHost) setHostStep(nextStep as HostStep)
    else setPlayerStep(nextStep as PlayerStep)
  }

  const chooseFranchise = (teamId: string | null) => send({ type: 'SELECT_TEAM', teamId })

  if (step === 'waiting') {
    return <SharedWaitingLobby state={state} clientId={clientId} send={send} onLeave={onLeave} />
  }

  const continueFromFranchise = () => {
    if (!selectedTeam) return
    setStep(isHost ? 'auction' : 'review')
  }

  return (
    <div className="lobby-shell setup-lobby-shell">
      <header className="lobby-topbar setup-topbar">
        <div className="lobby-brand">
          <span className="brand-mark small"><Gavel size={14} /></span>
          <div>
            <strong>ROOM {state.roomCode}</strong>
            <small>{isHost ? 'Host setup' : `Hosted by ${host?.name ?? 'Host'}`}</small>
          </div>
        </div>
        <div className="setup-role-pill">
          {isHost ? <Gavel size={14} /> : <Users size={14} />}
          <span>{isHost ? 'HOST CONTROL' : 'PLAYER JOIN'}</span>
        </div>
        <button type="button" className="chip-button setup-leave-button" onClick={onLeave} aria-label="Leave room">
          <LogOut size={14} /><span>Leave</span>
        </button>
      </header>

      <div className="setup-lobby-main">
        <section className="setup-intro">
          <span className="eyebrow">{isHost ? 'BUILD YOUR AUCTION ROOM' : 'JOIN YOUR AUCTION ROOM'}</span>
          <h1>
            {step === 'franchise'
              ? isHost ? 'Choose your franchise' : 'Claim your franchise'
              : step === 'name'
                ? 'Introduce yourself'
              : step === 'auction'
                ? 'Configure the auction'
                : step === 'timer'
                  ? 'Set the bidding pace'
                  : 'Review before you enter'}
          </h1>
          <p>
            {step === 'franchise'
              ? 'Your choice is reserved across the room as soon as it is selected.'
              : step === 'name'
                ? 'Your room connection is authenticated. Choose the name other managers will see.'
              : step === 'auction'
                ? 'Choose from the existing auction modes, player pools, purses, and retained-player pricing.'
                : step === 'timer'
                  ? 'Pick a supported clock preset or tune its existing open and bid durations.'
                  : 'Check your franchise and synchronized auction details before moving into the shared lobby.'}
          </p>
        </section>

        <LobbyProgress steps={progress} activeStep={step} />

        <main className="setup-step-card lobby-flow-step" key={step}>
          {isHost ? (
            <HostSetupSteps
              step={step as Exclude<HostStep, 'waiting'>}
              state={state}
              clientId={clientId}
              selectedTeam={selectedTeam}
              send={send}
              onSelectFranchise={chooseFranchise}
              onEditStep={setHostStep}
            />
          ) : (
            <PlayerJoinSteps
              step={step as Exclude<PlayerStep, 'waiting'>}
              state={state}
              clientId={clientId}
              displayName={displayName}
              selectedTeam={selectedTeam}
              onDisplayNameChange={setDisplayName}
              onSelectFranchise={chooseFranchise}
            />
          )}
        </main>
      </div>

      <footer className="lobby-footer-bar setup-footer">
        <div className="lobby-footer-status">
          <strong>{selectedTeam ? `${selectedTeam.short} selected` : 'Select a franchise to continue'}</strong>
          <span>
            {step === 'name'
              ? `Connected to room ${state.roomCode}`
              : isHost
                ? `Host · ${state.participants.length} participant${state.participants.length === 1 ? '' : 's'} joined`
                : `Player · Hosted by ${host?.name ?? 'Host'}`}
          </span>
        </div>
        <div className="setup-footer-actions">
          {(isHost ? step !== 'franchise' : step !== 'name') && (
            <button
              type="button"
              className="secondary-cta"
              onClick={() => {
                if (step === 'auction') setStep('franchise')
                else if (step === 'timer') setStep('auction')
                else if (step === 'review') setStep(isHost ? 'timer' : 'franchise')
                else if (step === 'franchise' && !isHost) setStep('name')
              }}
            >
              <ArrowLeft size={15} /><span>Back</span>
            </button>
          )}
          {step === 'review' ? (
            <button
              type="button"
              className="primary-cta start-cta"
              disabled={!selectedTeam}
              onClick={() => setStep('waiting')}
            >
              <span>{isHost ? 'Open waiting lobby' : 'Enter waiting lobby'}</span><ArrowRight size={16} />
            </button>
          ) : (
            <button
              type="button"
              className="primary-cta start-cta"
              disabled={step === 'franchise' && !selectedTeam || step === 'name' && !displayName.trim()}
              onClick={() => {
                if (step === 'name') {
                  const cleanName = displayName.trim().slice(0, 24)
                  onSavePlayerName(cleanName)
                  send({ type: 'SET_NAME', name: cleanName })
                  setStep('franchise')
                } else if (step === 'franchise') continueFromFranchise()
                else if (step === 'auction') setStep('timer')
                else if (step === 'timer') setStep('review')
              }}
            >
              <span>{step === 'timer' ? 'Review setup' : 'Continue'}</span><ArrowRight size={16} />
            </button>
          )}
        </div>
      </footer>
    </div>
  )
}
