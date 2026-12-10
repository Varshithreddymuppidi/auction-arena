import { useState } from 'react'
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
  const busy = status === 'connecting' || status === 'reconnecting'
  const { theme, toggleTheme } = useTheme()

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (tab === 'create') {
      onCreateRoom(name.trim() || 'Host')
    } else {
      onJoinRoom(roomCode, name.trim() || 'Manager')
    }
  }

  return (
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
                onClearError()
              }}
            >
              Join Room
            </button>
          </div>

          <form className="entry-form" onSubmit={handleSubmit}>
            {initialRoomCode && tab === 'join' && (
              <div className="invite-banner">
                <Trophy size={14} />
                <span>
                  Invited to room <strong>{initialRoomCode}</strong>
                </span>
              </div>
            )}

            <label className="field-group">
              <span>Your display name</span>
              <input
                type="text"
                maxLength={24}
                placeholder={tab === 'create' ? 'e.g. Varshith (Host)' : 'e.g. Arjun'}
                value={name}
                onChange={event => {
                  setName(event.target.value)
                  if (error) onClearError()
                }}
                autoComplete="nickname"
              />
            </label>

            {tab === 'join' && (
              <label className="field-group">
                <span>Room code</span>
                <input
                  type="text"
                  maxLength={8}
                  placeholder="Enter 6-character code"
                  value={roomCode}
                  className="code-input"
                  onChange={event => {
                    setRoomCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    if (error) onClearError()
                  }}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </label>
            )}

            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="primary-cta"
              disabled={busy || (tab === 'join' && roomCode.trim().length < 4)}
            >
              <span>
                {busy
                  ? 'Connecting…'
                  : tab === 'create'
                    ? 'Create Auction Room'
                    : 'Join Auction Room'}
              </span>
              <ArrowRight size={14} />
            </button>
          </form>

          <p className="entry-card-note">
            {tab === 'create'
              ? 'You will be the room host and can customize the rules before inviting friends.'
              : 'Ask your host for the 6-character room code or tap their shared invite link.'}
          </p>
        </section>
      </section>
    </main>
  )
}
