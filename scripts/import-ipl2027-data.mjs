import { readFile, writeFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const auctionUrl = 'https://www.iplt20.com/cms/files/jot2qw8s50z1/1C2rzkzPKzoAooxX6DUxJ2/98f575a1549feb25c4834476e1cfd4cb/TATA_IPL_2027_Auction_List_3rd_December.pdf'
const retainedUrl = 'https://www.iplt20.com/cms/files/jot2qw8s50z1/1YiPT45UgZ1olwgjsAjlG4/923c2a85f32a8e6b054a4b553ed98fe0/TATA_IPL_2027_-_Retained_Player_List.pdf'
const franchises = [
  { id:'csk', short:'CSK', name:'Chennai Super Kings', purse:28.05 },
  { id:'dc', short:'DC', name:'Delhi Capitals', purse:39.5 },
  { id:'gt', short:'GT', name:'Gujarat Titans', purse:8.75 },
  { id:'kkr', short:'KKR', name:'Kolkata Knight Riders', purse:41.65 },
  { id:'lsg', short:'LSG', name:'Lucknow Super Giants', purse:47.45 },
  { id:'mi', short:'MI', name:'Mumbai Indians', purse:30.25 },
  { id:'pbks', short:'PBKS', name:'Punjab Kings', purse:18.6 },
  { id:'rr', short:'RR', name:'Rajasthan Royals', purse:27.05 },
  { id:'rcb', short:'RCB', name:'Royal Challengers Bengaluru', purse:14.15 },
  { id:'srh', short:'SRH', name:'Sunrisers Hyderabad', purse:40.15 },
]
const countryCodes = {
  India:'in', Australia:'au', 'New Zealand':'nz', 'South Africa':'za', 'Sri Lanka':'lk',
  'West Indies':'wi', England:'gb-eng', Afghanistan:'af', USA:'us', Canada:'ca',
  Netherlands:'nl', Bangladesh:'bd', Ireland:'ie', Zimbabwe:'zw', Scotland:'gb-sct',
  Namibia:'na', Nepal:'np', Oman:'om', 'United Arab Emirates':'ae', Italy:'it',
  Pakistan:'pk', 'Papua New Guinea':'pg', Kenya:'ke', 'Hong Kong':'hk',
}
const palettes = ['#d6a84d','#3f73a7','#67a783','#c46356','#8363a8','#4a8b99']
const nameKey = name => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

async function openPdf(filePath, url) {
  const data = filePath
    ? new Uint8Array(await readFile(filePath))
    : new Uint8Array(await fetch(url, { headers:{ 'User-Agent':'AuctionArenaIPL2027DataImporter/1.0 (data extraction)' } }).then(response => {
      if (!response.ok) throw new Error(`Download failed: ${response.status} ${url}`)
      return response.arrayBuffer()
    }))
  return getDocument({ data, useSystemFonts:true }).promise
}

async function getPageRows(document) {
  const rows = []
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    let current = null
    const page = await document.getPage(pageNumber)
    const content = await page.getTextContent()
    const byY = new Map()
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue
      const y = Math.round(item.transform[5] * 2) / 2
      const row = byY.get(y) ?? []
      row.push({ x:item.transform[4], text:item.str.trim() })
      byY.set(y, row)
    }
    for (const [, items] of [...byY.entries()].sort((a, b) => b[0] - a[0])) {
      items.sort((a, b) => a.x - b.x)
      const serial = items.find(item => item.x < 76 && /^\d+$/.test(item.text))
      if (serial) {
        current = { serial:Number(serial.text), items:[...items] }
        rows.push(current)
      } else if (current && items.some(item => item.x > 600)) {
        current.items.push(...items)
      }
    }
  }
  return rows
}

function texts(items, minX, maxX) {
  return items.filter(item => item.x >= minX && item.x < maxX).map(item => item.text).join(' ').replace(/\s+/g, ' ').trim()
}

function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('')
}

function categoryFor(country, capStatus, hasInternationalCaps) {
  const overseas = country !== 'India'
  const capped = capStatus === 'Capped' || (capStatus === 'Associate' && hasInternationalCaps)
  if (overseas) return capped ? 'Capped Overseas' : 'Uncapped Overseas'
  return capped ? 'Capped Indian' : 'Uncapped Indian'
}

function parseAuction(rows) {
  const failed = []
  const players = rows.map(row => {
    const { items, serial } = row
    const first = texts(items, 120, 185)
    const surname = texts(items, 185, 235)
    const name = `${first} ${surname}`.replace(/\s+/g, ' ').trim()
    const countryText = texts(items, 235, 292)
    const country = Object.keys(countryCodes).find(candidate => countryText.startsWith(candidate)) ?? countryText
    const specialism = texts(items, 370, 420)
    const batting = texts(items, 415, 443)
    const bowling = texts(items, 443, 522)
    const internationalCaps = [texts(items, 520, 550), texts(items, 550, 580), texts(items, 580, 602)].map(value => Number(value) || 0)
    const capStatus = texts(items, 678, 712)
    const basePriceLakh = Number(texts(items, 710, 736))
    if (!name || !country || !basePriceLakh || !specialism) { failed.push({ serial, name, country, basePriceLakh, specialism }); return null }
    const role = specialism === 'BATTER' ? 'Batter' : specialism === 'WICKETKEEPER' ? 'WK-Batter' : specialism === 'ALL-ROUNDER' ? 'All-rounder' : 'Bowler'
    const capped = capStatus === 'Capped' || (capStatus === 'Associate' && internationalCaps.some(count => count > 0))
    const playerCategory = categoryFor(country, capped ? 'Capped' : 'Uncapped', false)
    return {
      id:`auction-${String(serial).padStart(3, '0')}`,
      auctionSerial:serial,
      name,
      country,
      countryCode:countryCodes[country] ?? 'xx',
      category:playerCategory,
      role,
      batting:batting || 'Unlisted',
      bowling:bowling || '—',
      basePrice:Math.round(basePriceLakh) / 100,
      basePriceSource:'official-auction-list',
      rating:null,
      matches:null,
      runs:null,
      wickets:null,
      accent:palettes[serial % palettes.length],
      initials:initials(name),
      overseas:country !== 'India',
      internationalCaps,
      set:texts(items, 95, 125),
    }
  }).filter(Boolean)
  if (failed.length) console.log('Auction rows needing review:', JSON.stringify(failed.slice(0, 50)))
  return players
}

async function parseRetained(document) {
  const firstHalfTeams = ['csk','dc','gt','kkr','lsg']
  const secondHalfTeams = ['mi','pbks','rr','rcb','srh']
  const teams = [...firstHalfTeams, ...secondHalfTeams]
  const nameRanges = [[50,120],[150,220],[240,320],[340,415],[435,505]]
  const salaryRanges = [[120,150],[220,240],[320,340],[415,433],[505,535]]
  const retained = Object.fromEntries(teams.map(teamId => [teamId, []]))
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber)
    const content = await page.getTextContent()
    const byY = new Map()
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue
      const y = Math.round(item.transform[5] * 2) / 2
      const row = byY.get(y) ?? []
      row.push({ x:item.transform[4], text:item.str.trim() })
      byY.set(y, row)
    }
    for (const [y, items] of byY) {
      if ((y < 450 && y > 325) || y < 150) continue
      for (let column = 0; column < 5; column += 1) {
        const name = texts(items, ...nameRanges[column]).replace(/\s+/g, ' ').trim()
        const salary = Number(texts(items, ...salaryRanges[column]))
        if (!name || name === 'Player' || name.startsWith('No of ') || name.startsWith('Total ') || name.startsWith('Retention ') || name.startsWith('Salary cap')) continue
        if (!salary || !/^\*?\s*[A-Za-z]/.test(name)) continue
        const teamId = teams[column + (y < 450 ? 5 : 0)]
        const overseas = name.startsWith('*')
        const displayName = name.replace(/^\*\s*/, '').replace(/\s*\(T\)$/, '').trim()
        retained[teamId].push({
          id:`retained-${teamId}-${String(retained[teamId].length + 1).padStart(2, '0')}`,
          name:displayName,
          teamId,
          overseas,
          traded:name.includes('(T)'),
          contractSalaryLakh:salary,
        })
      }
    }
  }
  return retained
}

const auctionPdf = process.argv[2]
const retainedPdf = process.argv[3]
const auctionDocument = await openPdf(auctionPdf, auctionUrl)
const retainedDocument = await openPdf(retainedPdf, retainedUrl)
const auctionRows = await getPageRows(auctionDocument)
const auctionPlayers = parseAuction(auctionRows)
console.log(`Parsed auction PDF rows: ${auctionRows.length}`)
const retainedByTeam = await parseRetained(retainedDocument)
const retainedPlayers = Object.values(retainedByTeam).flat()
console.log('Retained team parse counts:', JSON.stringify(Object.fromEntries(Object.entries(retainedByTeam).map(([team, rows]) => [team, rows.length]))))
const allNameKeys = [...auctionPlayers, ...retainedPlayers].map(player => nameKey(player.name))
const duplicateNames = [...new Set(allNameKeys.filter((name, index) => allNameKeys.indexOf(name) !== index))]
if (auctionPlayers.length !== 282) throw new Error(`Official auction list parsed ${auctionPlayers.length} players; expected 282`)
if (retainedPlayers.length !== 184) throw new Error(`Retained roster parsed ${retainedPlayers.length} players; expected 184`)
if (duplicateNames.length) throw new Error(`Duplicate official identities across modes: ${duplicateNames.join(', ')}`)

const output = {
  season:2027,
  purseSnapshotDate:'2026-12-04',
  sources:{ auctionList:auctionUrl, retainedList:retainedUrl, officialOverview:'https://www.iplt20.com/auction/2027' },
  officialCounts:{ auctionListed:auctionPlayers.length, retained:retainedPlayers.length, total:auctionPlayers.length+retainedPlayers.length },
  franchises:franchises.map(franchise => ({
    ...franchise,
    maxSquad:25,
    minSquad:18,
    maxOverseas:8,
    retainedPlayers:retainedByTeam[franchise.id],
    retainedCount:retainedByTeam[franchise.id].length,
    overseasRetained:retainedByTeam[franchise.id].filter(player => player.overseas).length,
    squadVacancies:25-retainedByTeam[franchise.id].length,
    overseasVacancies:8-retainedByTeam[franchise.id].filter(player => player.overseas).length,
  })),
  auctionPlayers,
  retainedPlayers,
}
await writeFile(path.join(root, 'src/data/ipl2027.json'), `${JSON.stringify(output, null, 2)}\n`, 'utf8')
console.log(`Imported ${auctionPlayers.length} official lots and ${retainedPlayers.length} retained players (${output.officialCounts.total} unique identities).`)
