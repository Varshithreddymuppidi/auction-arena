import { PublicFooter } from './PublicFooter.tsx'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Gavel, Link2, Moon, ShieldCheck, Sun, Trophy, Users } from 'lucide-react'
import type { ConnectionStatus } from '../hooks/useMultiplayerRoom.ts'
import { useTheme } from '../hooks/useTheme.ts'

type EntryScreenProps = {
  initialRoomCode: string
  savedName: string
  status: ConnectionStatus
  error: string | null
  onClearError: () => void
  onCreateRoom: (name: string) => void
  onJoinRoom: (roomCode: string, name: string) => void
}

export function EntryScreen({
  initialRoomCode,
  savedName,
  status,
  error,
  onClearError,
  onCreateRoom,
  onJoinRoom,
}: EntryScreenProps) {
  const [tab, setTab] = useState<'create' | 'join'>(initialRoomCode ? 'join' : 'create')
  const [name, setName] = useState(savedName)
  const [roomCode, setRoomCode] = useState(initialRoomCode)
  const [validationError, setValidationError] = useState<string | null>(null)
  const submitting = useRef(false)
  const busy = status === 'connecting' || status === 'reconnecting'
  const { theme, toggleTheme } = useTheme()

  useEffect(() => {
    if (!busy) submitting.current = false
  }, [busy])

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (busy || submitting.current) return
    if (tab === 'create') {
      const cleanName = name.trim()
      if (!cleanName) {
        setValidationError('Enter a host display name to create the room.')
        return
      }
      setValidationError(null)
      submitting.current = true
      onCreateRoom(cleanName)
    } else {
      if (roomCode.trim().length !== 6) {
        setValidationError('Enter the 6-character room code to continue.')
        return
      }
      setValidationError(null)
      submitting.current = true
      onJoinRoom(roomCode, name.trim() || 'Manager')
    }
  }

  const visibleError = validationError ?? error

  return (
    <>
    <main className="entry-screen">
      <header className="entry-header">
        <div className="brand-lockup">
          <span className="brand-mark">
            <Gavel size={14} />
          </span>
          <div>
            <strong>AUCTION ARENA</strong>
            <small>MULTIPLAYER IPL DRAFT ROOM</small>
          </div>
        </div>
        <div className="entry-header-actions">
          <span className="phase-pill">PHASE 1 · LIVE ROOMS</span>
          <button
            type="button"
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      <section className="entry-grid">
        <div className="entry-hero">
          <span className="kicker-line">THE BIGGEST NIGHT IN CRICKET</span>
          <h1>
            DRAFT WITH <em>FRIENDS.</em>
          </h1>
          <p className="hero-lead">
            Create an online auction room, share the code or invite link, claim your IPL franchise, and outbid rivals in real time.
          </p>

          <ul className="feature-pills" aria-label="Room highlights">
            <li>
              <Users size={14} />
              <span>Human-only franchises (no AI bots)</span>
            </li>
            <li>
              <Link2 size={14} />
              <span>Join via 6-character code or link</span>
            </li>
            <li>
              <ShieldCheck size={14} />
              <span>Host controls mode, purse & clock</span>
            </li>
          </ul>
        </div>

        <section className="entry-card" aria-label="Create or join an auction room">
          <div className="segmented-tabs" role="tablist" aria-label="Room action">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'create'}
              className={tab === 'create' ? 'active' : ''}
              onClick={() => {
                setTab('create')
                setValidationError(null)
                onClearError()
              }}
            >
              Create Room
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'join'}
              className={tab === 'join' ? 'active' : ''}
              onClick={() => {
                setTab('join')
                setValidationError(null)
                onClearError()
              }}
            >
              Join Room
            </button>
          </div>

          <form className="entry-form" onSubmit={handleSubmit}>
            <div className="entry-flow-heading">
              <span className="eyebrow">{tab === 'create' ? 'HOST SETUP · STEP 1' : 'PLAYER JOIN · STEP 1'}</span>
              <strong>{tab === 'create' ? 'Create your control room' : 'Connect to a room'}</strong>
              <small>{tab === 'create' ? 'Your room will be ready for franchise selection and settings.' : 'Enter the room code to connect securely. You’ll add your display name next.'}</small>
            </div>
            {initialRoomCode && tab === 'join' && (
              <div className="invite-banner">
                <Trophy size={14} />
                <span>
                  Invited to room <strong>{initialRoomCode}</strong>
                </span>
              </div>
            )}

            {tab === 'join' && (
              <label className="field-group">
                <span>Room code</span>
                <input
                  type="text"
                  maxLength={6}
                  placeholder="Enter 6-character code"
                  value={roomCode}
                  className="code-input"
                  onChange={event => {
                    setRoomCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    setValidationError(null)
                    if (error) onClearError()
                  }}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </label>
            )}

            {tab === 'create' && (
              <label className="field-group">
                <span>{tab === 'create' ? 'Host display name' : 'Player display name'}</span>
                <input
                  type="text"
                  maxLength={24}
                  placeholder={tab === 'create' ? 'e.g. Varshith' : 'e.g. Arjun'}
                  value={name}
                  onChange={event => {
                    setName(event.target.value)
                    setValidationError(null)
                    if (error) onClearError()
                  }}
                  autoComplete="nickname"
                  autoFocus
                />
              </label>
            )}

            {visibleError && (
              <div className="form-error" role="alert">
                {visibleError}
              </div>
            )}

            <button
              type="submit"
              className="primary-cta"
              disabled={busy || (tab === 'join' && roomCode.trim().length === 0)}
            >
              <span>
                {busy
                  ? 'Connecting…'
                  : tab === 'create'
                    ? 'Create Auction Room'
                    : 'Connect to Auction Room'}
              </span>
              <ArrowRight size={14} />
            </button>
          </form>

          <p className="entry-card-note">
            {tab === 'create'
              ? 'You will choose a franchise, configure the auction, and invite players.'
              : 'After connecting, enter your display name and select an available franchise.'}
          </p>
        </section>
      </section>
    </main>
    <PublicFooter />
    </>
  )
}
