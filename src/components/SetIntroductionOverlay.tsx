import { useEffect, useState } from 'react'
import { auctionSetName } from '../data/auctionSets'
import { introductionFrame, type SetIntroduction } from '../domain/setIntroduction'

export function SetIntroductionOverlay({ intro, serverTime }: { intro: SetIntroduction; serverTime?: number }) {
  const [frame, setFrame] = useState(() => introductionFrame(intro, serverTime ?? Date.now()))

  useEffect(() => {
    const baseline = serverTime ?? Date.now()
    const receivedAt = performance.now()
    let request = 0
    const update = () => {
      const now = baseline + performance.now() - receivedAt
      setFrame(introductionFrame(intro, now))
      if (intro.pausedAt === undefined && now < intro.endsAt) request = requestAnimationFrame(update)
    }
    update()
    return () => cancelAnimationFrame(request)
  }, [intro, serverTime])

  return (
    <div className="set-introduction" style={{ opacity: frame.kind === 'start' ? frame.opacity : 1 }}>
      <div className="set-introduction-content" style={{ opacity: frame.kind === 'name' ? frame.opacity : 1 }}>
        {frame.kind === 'name' && <><strong>{intro.code}</strong><span>{auctionSetName(intro.code)}</span></>}
        {frame.kind === 'countdown' && <strong>{frame.count}</strong>}
        {frame.kind === 'start' && <strong>{intro.opening ? 'AUCTION STARTS' : 'BIDDING STARTS'}</strong>}
      </div>
    </div>
  )
}
