import { describe, expect, test } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rankMeme } from '../src/domain/rankMemes.ts'
import { createInitialRoomState, getAuctionAnalytics } from '../src/domain/auction.ts'
import { MemeVideo } from '../src/components/RankMeme.tsx'
import { serveMeme } from '../server/memes.ts'

describe('one reaction per rank', () => {
  const orders = [
    'first',
    'first last',
    'first middle last',
    'first second second-last last',
    'first second middle second-last last',
    'first second middle third-last second-last last',
    'first second middle middle third-last second-last last',
    'first second middle middle middle third-last second-last last',
    'first second middle middle middle middle third-last second-last last',
    'first second middle middle middle middle middle third-last second-last last',
  ]
  orders.forEach((order, index) => {
    const total = index + 1
    test(total + ' participants', () => {
      const results = Array.from({ length: total }, (_, i) => rankMeme(i + 1, total))
      expect(results.map(result => result.key).join(' ')).toEqual(order)
      expect(new Set(results.filter(r => r.key === 'middle').map(r => r.src)).size).toBeLessThanOrEqual(1)
    })
  })
  test('invalid standings', () => {
    for (const [rank, total] of [[0, 3], [4, 3], [1.5, 5], [1, NaN]]) {
      expect(() => rankMeme(rank, total)).toThrow(RangeError)
    }
  })
})

test('participants see the same team assignments across serialised room snapshots, including ties', () => {
  const state = createInitialRoomState({ hostId: 'host', hostName: 'Host' })
  state.phase = 'complete'
  state.participants = state.teams.slice(0, 7).map((team, i) => ({
    ...state.participants[0], id: String(i), name: 'Owner ' + i, teamId: team.id, connected: i !== 3,
  }))
  const standings = (snapshot: typeof state) => {
    const rows = getAuctionAnalytics(snapshot).teams
    return rows.map(({ team }, i) => [team.id, rankMeme(i + 1, rows.length).key])
  }
  const peer = JSON.parse(JSON.stringify(state))
  peer.participants.reverse()
  expect(standings(peer)).toEqual(standings(state))
  expect(standings(peer)).toHaveLength(7)
})

test('caption is present before any media loads', () => {
  const meme = rankMeme(3, 3)
  const html = renderToStaticMarkup(<MemeVideo meme={meme} />)
  expect(html).toContain(meme.caption)
  expect(html).toContain(meme.src)
})

test('missing files return 404 and local clips support byte ranges', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'arena-memes-'))
  const server = createServer((req, res) => serveMeme(req, res, dir, req.url!))
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No test server')
    const url = 'http://127.0.0.1:' + address.port + rankMeme(1, 3).src
    expect((await fetch(url)).status).toBe(404)
    mkdirSync(join(dir, 'memes'))
    writeFileSync(join(dir, 'memes', 'first.mp4'), '0123456789')
    const response = await fetch(url, { headers: { Range: 'bytes=2-5' } })
    expect(response.status).toBe(206)
    expect(response.headers.get('content-type')).toBe('video/mp4')
    expect(await response.text()).toBe('2345')
  } finally {
    server.close()
    rmSync(dir, { recursive: true })
  }
})
