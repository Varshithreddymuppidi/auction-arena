import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { players } from '../src/data/players.ts'
import type { Player, PlayerCategory } from '../src/domain/types.ts'

type PhotoAttribution = {
  file: string
  author: string
  licence: string
  licenceUrl: string
  sourceUrl: string
}

type SparqlResponse = { results: { bindings: Array<{ person: { value: string } }> } }
type WikidataEntityResponse = { entities: Record<string, { claims?: Record<string, Array<{ rank?: string; mainsnak?: { datavalue?: { value?: unknown } } }>> }> }
type CommonsResponse = { query?: { pages?: Record<string, { imageinfo?: Array<{ thumburl?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }> }> } }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const photosDir = path.join(root, 'public', 'players')
const manifestPath = path.join(root, 'src', 'data', 'photos.json')
const userAgent = 'AuctionArenaPhotoFetcher/1.0 (https://github.com/Varshithreddymuppidi/auction-arena; freely licensed player portrait downloader)'
const minimumDelayMs = 1_100
const countryEntity: Record<string, string> = {
  India:'Q668', Australia:'Q408', 'New Zealand':'Q664', 'South Africa':'Q258',
  England:'Q145', Afghanistan:'Q889',
}
const roleCricketer = 'Q12299841'
let lastRequestAt = 0

function wait(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function request(url: string, accept = 'application/json'): Promise<Response> {
  const elapsed = Date.now() - lastRequestAt
  if (elapsed < minimumDelayMs) await wait(minimumDelayMs - elapsed)
  lastRequestAt = Date.now()
  const response = await fetch(url, {
    headers:{ 'User-Agent':userAgent, Accept:accept },
    signal:AbortSignal.timeout(30_000),
  })
  if (response.status === 429 || response.status === 503) {
    await wait(5_000)
    return request(url, accept)
  }
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${new URL(url).hostname}`)
  return response
}

function literal(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

async function resolveWikidataEntity(player: Player): Promise<{ qid: string | null; ambiguous: boolean }> {
  const withEspnId = (player as Player & { espnId?: string }).espnId
  const country = countryEntity[player.country]

  const identity = withEspnId
    ? `?person wdt:P2697 "${literal(withEspnId)}".`
    : `?person rdfs:label "${literal(player.name)}"@en;
         wdt:P106/wdt:P279* wd:${roleCricketer}.
       {
         ${country ? `{ ?person wdt:P27 wd:${country}. } UNION { ?person wdt:P1532 wd:${country}. } UNION` : ''}
         { ?person (wdt:P27|wdt:P1532) ?matchedCountry. ?matchedCountry rdfs:label "${literal(player.country)}"@en. }
       }`
  const query = `SELECT DISTINCT ?person WHERE { ${identity} } LIMIT 20`
  const endpoint = `https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}&format=json`
  const result = await (await request(endpoint, 'application/sparql-results+json')).json() as SparqlResponse
  const qids = [...new Set(result.results.bindings.map(binding => binding.person.value.split('/').pop() ?? ''))].filter(Boolean)
  if (qids.length > 1) {
    console.warn(`  AMBIGUOUS ${player.name}: ${qids.join(', ')}; skipped to avoid a wrong photo`)
    return { qid:null, ambiguous:true }
  }
  if (!qids.length) console.warn(`  NO MATCH ${player.name}: no unique name / cricketer / country match`)
  return { qid:qids[0] ?? null, ambiguous:false }
}

function cleanMetadata(value: string | undefined): string {
  if (!value) return ''
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function acceptableLicence(shortName: string): boolean {
  const licence = shortName.trim().toLowerCase()
  if (/\b(?:nc|nd)\b/.test(licence)) return false
  if (/^cc0(?:\b|\s)/.test(licence) || /^cc zero(?:\b|\s)/.test(licence)) return true
  if (/^public domain(?:\b|\s|[-(])/.test(licence)) return true
  return /^cc by(?:-sa)?(?:\b|\s|[-(])/.test(licence)
}

async function getCommonsImage(fileTitle: string): Promise<PhotoAttribution | null> {
  const title = fileTitle.startsWith('File:') ? fileTitle : `File:${fileTitle}`
  const api = new URL('https://commons.wikimedia.org/w/api.php')
  api.search = new URLSearchParams({
    action:'query', format:'json', formatversion:'2', prop:'imageinfo',
    iiprop:'url|extmetadata', iiurlwidth:'600', titles:title,
  }).toString()
  const data = await (await request(api.toString())).json() as CommonsResponse
  const info = Object.values(data.query?.pages ?? {})[0]?.imageinfo?.[0]
  if (!info) return null
  const metadata = info.extmetadata ?? {}
  const licence = cleanMetadata(metadata.LicenseShortName?.value)
  if (!licence || !acceptableLicence(licence)) return null
  const licenceUrl = cleanMetadata(metadata.LicenseUrl?.value)
  const sourceUrl = cleanMetadata(info.descriptionurl)
  const author = cleanMetadata(metadata.Artist?.value) || 'Not credited on Commons'
  if (!info.thumburl || !licenceUrl || !sourceUrl) return null
  return { file:info.thumburl, author, licence, licenceUrl, sourceUrl }
}

function mainImageClaim(entity: WikidataEntityResponse['entities'][string]): string | null {
  const claims = entity.claims?.P18 ?? []
  const statement = claims.find(claim => claim.rank === 'preferred') ?? claims[0]
  const value = statement?.mainsnak?.datavalue?.value
  return typeof value === 'string' ? value : null
}

async function downloadJpeg(url: string, destination: string): Promise<boolean> {
  const response = await request(url, 'image/jpeg,image/*;q=0.8')
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    console.warn('  SKIP thumbnail: Wikimedia did not return JPEG data')
    return false
  }
  const temporary = `${destination}.part`
  await writeFile(temporary, bytes)
  await rename(temporary, destination)
  return true
}

async function saveManifest(records: Record<string, PhotoAttribution | null>, completed: Set<string>, final = false) {
  const ordered: Record<string, PhotoAttribution | null> = {}
  for (const player of players) {
    if (final || completed.has(player.id)) ordered[player.id] = records[player.id] ?? null
  }
  const temporary = `${manifestPath}.part`
  await writeFile(temporary, `${JSON.stringify(ordered, null, 2)}\n`, 'utf8')
  await rename(temporary, manifestPath)
}

async function main() {
  await mkdir(photosDir, { recursive:true })
  let records: Record<string, PhotoAttribution | null> = {}
  try {
    records = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, PhotoAttribution | null>
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  const completed = new Set<string>(Object.keys(records))
  const reasons: Record<string, string> = {}
  let networkErrors = 0
  for (const player of players) {
    const existing = records[player.id]
    if (existing && await fileExists(path.join(root, 'public', existing.file.replace(/^\//, '')))) {
      completed.add(player.id)
      continue
    }
    if (Object.prototype.hasOwnProperty.call(records, player.id) && existing === null) {
      completed.add(player.id)
      reasons[player.id] = 'no usable, unambiguous, approved image recorded'
      continue
    }

    console.log(`Checking ${player.name}...`)
    try {
      const { qid, ambiguous } = await resolveWikidataEntity(player)
      if (!qid) {
        records[player.id] = null
        completed.add(player.id)
        reasons[player.id] = ambiguous ? 'ambiguous Wikidata match' : 'no exact Wikidata match'
        await saveManifest(records, completed)
        continue
      }

      const entityUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims&format=json`
      const entityData = await (await request(entityUrl)).json() as WikidataEntityResponse
      const imageTitle = mainImageClaim(entityData.entities[qid] ?? {})
      if (!imageTitle) {
        console.warn(`  NO IMAGE ${player.name} (${qid}): entity has no P18 main image`)
        records[player.id] = null
        completed.add(player.id)
        reasons[player.id] = `no Wikidata P18 image (${qid})`
        await saveManifest(records, completed)
        continue
      }

      const commons = await getCommonsImage(imageTitle)
      if (!commons) {
        console.warn(`  REJECT ${player.name} (${qid}): Commons licence / thumbnail metadata is missing or not allowed`)
        records[player.id] = null
        completed.add(player.id)
        reasons[player.id] = `no acceptable Commons licence (${qid})`
        await saveManifest(records, completed)
        continue
      }

      const relativeFile = `/players/${player.id}.jpg`
      const destination = path.join(photosDir, `${player.id}.jpg`)
      if (!await downloadJpeg(commons.file, destination)) {
        records[player.id] = null
        completed.add(player.id)
        reasons[player.id] = `thumbnail was not JPEG (${qid})`
        await saveManifest(records, completed)
        continue
      }
      records[player.id] = { file:relativeFile, author:commons.author, licence:commons.licence, licenceUrl:commons.licenceUrl, sourceUrl:commons.sourceUrl }
      completed.add(player.id)
      console.log(`  SAVED ${relativeFile} · ${commons.licence} · ${commons.author}`)
      await saveManifest(records, completed)
    } catch (error) {
      networkErrors += 1
      reasons[player.id] = `request failed: ${error instanceof Error ? error.message : String(error)}`
      console.error(`  ERROR ${player.name}: ${reasons[player.id]}`)
      // Keep it absent, rather than writing null, so the next run retries it.
      completed.delete(player.id)
      delete records[player.id]
      await saveManifest(records, completed)
    }
  }

  await saveManifest(records, completed, networkErrors === 0)
  const photoCount = Object.values(records).filter(Boolean).length
  console.log('\nPhoto coverage by category:')
  const categories: PlayerCategory[] = ['Capped Indian','Uncapped Indian','Capped Overseas','Uncapped Overseas']
  for (const category of categories) {
    const group = players.filter(player => player.category === category)
    const count = group.filter(player => records[player.id]).length
    console.log(`  ${category}: ${count}/${group.length}`)
  }
  console.log(`\nTotal photos: ${photoCount}/${players.length}`)
  const noPhoto = players.filter(player => !records[player.id])
  console.log('Players without a photo:')
  for (const player of noPhoto) console.log(`  ${player.name}${reasons[player.id] ? ` — ${reasons[player.id]}` : ''}`)
  if (networkErrors) process.exitCode = 1
}

async function fileExists(file: string): Promise<boolean> {
  try {
    await readFile(file)
    return true
  } catch {
    return false
  }
}

await main()
