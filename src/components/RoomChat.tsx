import { memo, useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import type { ChatMessage } from '../domain/auctionFeed.ts'
import type { Team } from '../domain/types.ts'
import { TeamBadge } from './Badges.tsx'

export const RoomChat = memo(function RoomChat({
  messages,
  teams,
  onSend,
  compact = false,
}: {
  messages: ChatMessage[]
  teams: Team[]
  onSend: (text: string) => void
  compact?: boolean
}) {
  const [tab, setTab] = useState<'all' | 'bids' | 'sales' | 'chat'>('all')
  const [draft, setDraft] = useState('')
  const [showJump, setShowJump] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const atLatest = useRef(true)

  const visible = messages.filter(message => {
    if (tab === 'all') return true
    if (tab === 'bids') return message.type === 'bid'
    if (tab === 'sales') return message.type === 'sold' || message.type === 'unsold'
    return message.type === 'chat' || message.type === 'system'
  })

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    if (atLatest.current) {
      list.scrollTop = list.scrollHeight
      setShowJump(false)
    } else {
      setShowJump(true)
    }
  }, [messages[messages.length - 1]?.id, tab])

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const trimmed = draft.trim()
    if (!trimmed) return
    onSend(trimmed)
    setDraft('')
    atLatest.current = true
  }

  return (
    <section className={`auction-chat ${compact ? 'compact' : ''}`} aria-label="Room chat and live feed">
      <header className="auction-chat-header">
        <div>
          <h2>Room Feed</h2>
          <span>Live bids & friend chat</span>
        </div>
        {!compact && (
          <nav aria-label="Feed filters">
            {(['all', 'bids', 'sales', 'chat'] as const).map(value => (
              <button
                type="button"
                key={value}
                className={tab === value ? 'active' : ''}
                onClick={() => setTab(value)}
              >
                {value === 'all' ? 'All' : value === 'bids' ? 'Bids' : value === 'sales' ? 'Sales' : 'Chat'}
              </button>
            ))}
          </nav>
        )}
      </header>

      <div
        className="chat-feed-list"
        ref={listRef}
        aria-live="polite"
        onScroll={event => {
          const el = event.currentTarget
          const latest = el.scrollHeight - el.scrollTop - el.clientHeight < 48
          atLatest.current = latest
          setShowJump(!latest)
        }}
      >
        {visible.map(message => {
          const team = teams.find(candidate => candidate.id === message.teamId)
          return (
            <article
              key={message.id}
              className={`chat-message chat-${message.type}`}
              style={{ '--team': team?.primaryColor ?? '#686963' } as React.CSSProperties}
            >
              <span className="chat-badge">
                {team ? <TeamBadge team={team} size="small" /> : <span className="chat-system-mark">A</span>}
              </span>
              <div className="chat-message-copy">
                {message.type === 'chat' && (
                  <b>
                    {message.senderName ?? 'Manager'}
                    {team ? ` · ${team.short}` : ''}
                  </b>
                )}
                <span>{message.text}</span>
              </div>
              <time dateTime={new Date(message.ts).toISOString()}>
                {new Date(message.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </time>
            </article>
          )
        })}
        {!visible.length && <p className="chat-empty">No updates in this filter yet.</p>}
      </div>

      {showJump && (
        <button
          type="button"
          className="chat-jump-latest"
          onClick={() => {
            if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
            atLatest.current = true
            setShowJump(false)
          }}
        >
          Jump to latest
        </button>
      )}

      <form className="chat-composer" onSubmit={submit}>
        <input
          aria-label="Message the room"
          placeholder="Message friends in this room…"
          maxLength={300}
          value={draft}
          onChange={event => setDraft(event.target.value)}
        />
        <button type="submit" disabled={!draft.trim()} aria-label="Send message">
           <Send size={14} />
          <span>Send</span>
        </button>
      </form>
    </section>
  )
})
