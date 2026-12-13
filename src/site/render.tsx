import { renderToStaticMarkup } from 'react-dom/server'
import { PublicFooter } from '../components/PublicFooter.tsx'
import { createInitialRoomState, getPlayerSetLabel } from '../domain/auction.ts'
import { auctionSetName, classifyForScratch } from '../data/auctionSets.ts'
import { IPL_2027, getModePlayers, DEFAULT_RETAINED_PRICE_SETTINGS } from '../data/ipl2027.ts'
import type { PublicPage } from '../domain/publicRoutes.ts'
import { pages } from './content.ts'

const setup = { hostId: '', hostName: '', now: 0 }
const mini = createInitialRoomState({ ...setup, mode: 'mini-2027' }).players
const mega = createInitialRoomState({ ...setup, mode: 'scratch' }).players
const miniSets = new Map(mini.map(p => [p.id, getPlayerSetLabel(p)]))
// Classify before Mega replaces the original pace/spin set codes.
const classifications = new Map(getModePlayers('scratch', DEFAULT_RETAINED_PRICE_SETTINGS)
  .map(player => [player.id, classifyForScratch(player)]))
const retained = new Map(IPL_2027.retainedPlayers.map(p => [p.id, p.teamId.toUpperCase()]))
const roles = { BA: 'Batter', AL: 'All-rounder', WK: 'WK-Batter', SP: 'Spinner', FA: 'Fast bowler' }

function Filter({ label, name, values }: { label: string; name: string; values: string[] }) {
  return <label>{label}<select name={name}>
    <option value="">All</option>
    {[...new Set(values)].map(value => <option key={value} value={value}>
      {name === 'set' ? value + ' · ' + auctionSetName(value) : value}
    </option>)}
  </select></label>
}

function Directory({ slug }: { slug: PublicPage }) {
  const isMini = slug === 'mini-auction-players'
  const all = slug === 'players'
  const pool = isMini ? mini : mega
  const sets = [...new Set(pool.map(getPlayerSetLabel))]
  const rows = pool.map(player => {
    const team = retained.get(player.id)
    const classification = classifications.get(player.id)
    if (!classification?.category || !classification.role) throw new Error('Missing classification for ' + player.id)
    const [status, nation] = classification.category.split(' ')
    const role = roles[classification.role]
    return { player, team, role, status, nation, code: getPlayerSetLabel(player), miniCode: miniSets.get(player.id) }
  })
  if (all) rows.sort((a, b) => a.player.name.localeCompare(b.player.name, 'en'))
  return <>
    <h2>{pool.length} players · {all ? 'Both formats' : sets.length + ' sets'}</h2>
    <p>{all ? 'A Mini retention is available to bid on only in Mega. Compare both set codes to plan for either format.'
      : isMini ? 'Mini preserves the listed set memberships and moves capped sets ahead of uncapped sets. Retained players already occupy squad slots.'
      : 'The full Mega pool opens with 24 marquee players in MI1, MI2, MO1 and MO2. Capped Indian and overseas groups follow, then uncapped Indian and overseas groups. Shorter rooms use a subset.'}</p>
    <p>These are Auction Arena simulation lists and default base prices in crore. Official IPL lists and rules may differ. {isMini ? '' : 'Hosts can change retained players’ starting prices.'}</p>
    <form hidden id="filters">
      <label>Player name<input type="search" name="query" placeholder="Search players" /></label>
      <Filter label="Role" name="role" values={rows.map(r => r.role)} />
      <Filter label="Nationality" name="nation" values={['Indian', 'Overseas']} />
      <Filter label="Status" name="status" values={['Capped', 'Uncapped']} />
      <Filter label="Auction set" name="set" values={all ? [...miniSets.values(), ...sets] : sets} />
      <label>Sort by<select name="sort">
        <option value="">{all ? 'Directory order' : 'Set order'}</option>
        <option value="name">Name A–Z</option>
        <option value="low">Lowest price</option>
        <option value="high">Highest price</option>
      </select></label>
      <button type="reset">Clear filters</button>
      <output aria-live="polite" />
    </form>
    <ul id="players">
      {rows.map(({ player, role, team, status, nation, code, miniCode }) =>
        <li key={player.id} data-role={role} data-nation={nation} data-status={status}
          data-set={code} data-mini={all ? miniCode : undefined} data-price={player.basePrice}>
          <strong>{player.name}</strong><b>₹{player.basePrice.toFixed(2)} Cr</b>
          <span>{role} · {nation} · {status}</span>
          <span>{miniCode ? 'Mini · ' + miniCode : 'Mini · Retained by ' + team} / Mega{!isMini && ' · ' + code}</span>
        </li>)}
    </ul>
    <script defer src="/directory.js" />
  </>
}

export const footer = renderToStaticMarkup(<PublicFooter />)

export function renderPage(slug: PublicPage, origin: string, head: string) {
  const { title, description, sections, draft } = pages[slug]
  const url = origin + '/' + slug
  const heading = title + ' | Auction Arena'
  const metadata = renderToStaticMarkup(<>
    <title>{heading}</title>
    <meta name="description" content={description} />
    <link rel="canonical" href={url} />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Auction Arena" />
    <meta property="og:title" content={heading} />
    <meta property="og:description" content={description} />
    <meta property="og:url" content={url} />
    {draft && <meta name="robots" content="noindex,follow" />}
    <link rel="stylesheet" href="/guide.css" />
  </>)
  const body = renderToStaticMarkup(<main>
    <a className="brand" href="/">Auction Arena</a>
    {draft && <p><strong>Draft · Pending owner review</strong></p>}
    <h1>{title}</h1>
    <p>{description}</p>
    {sections ? sections.map(([label, text]) => <section key={label}><h2>{label}</h2><p>{text}</p></section>)
      : <Directory slug={slug} />}
    <a href="/">Play Auction Arena</a>
  </main>)
  return head + metadata + '</head><body>' + body + footer + '</body></html>'
}
