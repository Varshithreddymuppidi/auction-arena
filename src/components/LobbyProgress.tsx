import { Check } from 'lucide-react'

export type LobbyStepItem = { id: string; label: string }

export const HOST_LOBBY_STEPS: LobbyStepItem[] = [
  { id: 'create', label: 'Create room' },
  { id: 'franchise', label: 'Franchise' },
  { id: 'auction', label: 'Auction settings' },
  { id: 'timer', label: 'Timer' },
  { id: 'review', label: 'Review' },
  { id: 'waiting', label: 'Waiting room' },
]

export const PLAYER_LOBBY_STEPS: LobbyStepItem[] = [
  { id: 'join', label: 'Join room' },
  { id: 'name', label: 'Your name' },
  { id: 'franchise', label: 'Franchise' },
  { id: 'review', label: 'Review' },
  { id: 'waiting', label: 'Waiting room' },
]

export function LobbyProgress({ steps, activeStep }: { steps: LobbyStepItem[]; activeStep: string }) {
  const activeIndex = steps.findIndex(step => step.id === activeStep)

  return (
    <ol className="lobby-progress" aria-label="Auction setup progress">
      {steps.map((step, index) => {
        const complete = index < activeIndex
        const active = step.id === activeStep
        return (
          <li
            key={step.id}
            className={`lobby-progress-step ${active ? 'active' : ''} ${complete ? 'complete' : ''}`}
            aria-current={active ? 'step' : undefined}
          >
            <span className="lobby-progress-marker" aria-hidden="true">
              {complete ? <Check size={14} /> : index + 1}
            </span>
            <span>{step.label}</span>
          </li>
        )
      })}
    </ol>
  )
}
