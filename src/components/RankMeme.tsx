import { useCallback, useRef, useState } from 'react'
import { Trophy, Radio, RefreshCw, Share2 } from 'lucide-react'
import type { getAuctionAnalytics } from '../domain/auction.ts'
import { rankMeme } from '../domain/rankMemes.ts'
import { TeamBadge } from './Badges.tsx'
import './results.css'

type Reports = ReturnType<typeof getAuctionAnalytics>['teams']

export function MemeVideo({ meme }: { meme: ReturnType<typeof rankMeme> }) {
  const video = useRef<HTMLVideoElement | null>(null)
  const attach = useCallback((node: HTMLVideoElement | null) => {
    video.current?.pause()
    video.current = node
  }, [])
  const [source, setSource] = useState<string | null>(meme.src)
  const failed = source === null
  const [started, setStarted] = useState(false)
  const [ready, setReady] = useState(false)
  const Icon = meme.key === 'first' ? Trophy : Radio

  return <div className="reaction-screen">
    {(!ready || failed) && <div className="reaction-poster">
      <Icon size={46} aria-hidden />
      <strong>{meme.title}</strong>
      <span>{meme.caption}</span>
      {failed && <small>Video unavailable · Showing caption</small>}
    </div>}
    {source && <video key={source} ref={attach} src={source} muted playsInline controls preload="metadata"
      autoPlay={typeof window !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches}
      aria-label={meme.title} onLoadedMetadata={() => setReady(true)}
      onPlaying={() => setStarted(true)}
      onError={() => {
        setReady(false)
        setStarted(false)
        setSource(source === meme.src ? meme.webm : null)
      }} hidden={!ready} />}
    {!failed && <button type="button" className="reaction-replay" onClick={() => {
      const clip = video.current
      if (!clip) return
      if (started) clip.currentTime = 0
      void clip.play().catch(() => { /* Native controls remain available. */ })
    }}><RefreshCw size={14} /> {started ? 'Replay' : 'Play'}</button>}
  </div>
}

function ShareResult({ text: summary }: { text: string }) {
  const [message, setMessage] = useState('')
  async function share() {
    const text = summary + ' ' + window.location.origin + '/'
    try {
      if (navigator.share) await navigator.share({ text })
      else {
        await navigator.clipboard.writeText(text)
        setMessage('Result copied')
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) setMessage(text)
    }
  }
  return <>
    <button type="button" onClick={share}><Share2 size={16} /> Share result</button>
    {message && <small role="status">{message}</small>}
  </>
}

export default function RankMeme({ reports, myTeamId }: { reports: Reports; myTeamId?: string }) {
  const [selected, setSelected] = useState<string>()
  const [expanded, setExpanded] = useState(false)
  const index = Math.max(0, reports.findIndex(row => row.team.id === (selected ?? myTeamId)))
  const report = reports[index]
  if (!report) return null
  const rank = index + 1
  const meme = rankMeme(rank, reports.length)
  const { team, ownerName, averageRating } = report
  const mine = team.id === myTeamId

  return <section className="reactions" aria-label="Rank reactions">
    <div className={'reaction-feature reaction-' + meme.key}>
      <div className="reaction-info" aria-live="polite">
        <span className="eyebrow">{mine ? 'Your finish' : 'Final standing'} · {meme.title}</span>
        <div className="reaction-score"><strong>#{rank}</strong> of {reports.length} · {averageRating} avg rating</div>
        {team.players.length > 0 && team.players.every(player => player.rating == null) &&
          <p>No player ratings available. Unrated players count as zero.</p>}
        <TeamBadge team={team} size="large" />
        <h2>{team.name}</h2>
        <p>{ownerName}</p>
        <div className="reaction-actions">
          <button type="button" aria-expanded={expanded} aria-controls="reaction-board"
            onClick={() => setExpanded(!expanded)}>{expanded ? 'Hide leaderboard' : 'View leaderboard'}</button>
          {mine ? <ShareResult text={team.name + ' finished #' + rank + ' of ' + reports.length +
            ' in Auction Arena with ' + averageRating + ' avg rating. ' + meme.caption} />
            : myTeamId && <button type="button" onClick={() => setSelected(undefined)}>My result</button>}
        </div>
      </div>
      <MemeVideo key={team.id + meme.key} meme={meme} />
    </div>
    <div id="reaction-board" hidden={!expanded}>
      <h3>Final leaderboard</h3>
      <p>Choose a franchise to see its reaction above.</p>
      {reports.map((row, i) => <button type="button" key={row.team.id} aria-pressed={i === index}
        onClick={event => {
          setSelected(row.team.id)
          event.currentTarget.closest('.reactions')?.scrollIntoView({ block: 'start' })
        }}>
        <b>#{i + 1}</b><TeamBadge team={row.team} size="small" />
        <span><b>{row.team.name} · {row.ownerName}</b><small>{rankMeme(i + 1, reports.length).title}</small></span>
        <strong>{row.averageRating} avg</strong>
      </button>)}
    </div>
  </section>
}
