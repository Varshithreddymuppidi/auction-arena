import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { players as legacyPlayers } from '../src/data/players.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const publicPlayers = path.join(root, 'public', 'players')
const official = JSON.parse(readFileSync(path.join(root, 'src', 'data', 'ipl2027.json'), 'utf8')) as {
  auctionPlayers: Array<{id:string;name:string}>
  retainedPlayers: Array<{id:string;name:string}>
}
const photos = JSON.parse(readFileSync(path.join(root, 'src', 'data', 'photos.json'), 'utf8')) as Record<string, {file:string;author:string;licence:string;licenceUrl:string;sourceUrl:string}|null>
const rejected = new Set(JSON.parse(readFileSync(path.join(root, 'src', 'data', 'photos.rejected.json'), 'utf8')) as string[])
const normalize = (name:string) => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const legacyIdByName = new Map(legacyPlayers.map(player => [normalize(player.name), player.id]))
const photoExtensions = ['jpg', 'jpeg', 'png', 'webp']
const players = [...official.auctionPlayers, ...official.retainedPlayers]
let localCount = 0
let commonsCount = 0
let fallbackCount = 0

let missingCreditCount=0
for (const player of players) {
  const local=photoExtensions.some(extension=>existsSync(path.join(publicPlayers,`${player.id}.${extension}`)))
  const directCredit=photos[player.id]
  const legacyId=legacyIdByName.get(normalize(player.name))
  const isRejected=rejected.has(player.id)||Boolean(legacyId&&rejected.has(legacyId))
  const attribution=isRejected?null:directCredit??(legacyId?photos[legacyId]:null)
  const matchingLocalCredit=photoExtensions.some(extension=>directCredit?.file==='/players/'+player.id+'.'+extension)
  const hasCredit=Boolean((!local||matchingLocalCredit)&&attribution?.author&&attribution.licence&&attribution.licenceUrl&&attribution.sourceUrl)
  const recordedFile=attribution?.file?path.join(root,'public',attribution.file.replace(/^\//,'')):null
  const recordedPhoto=Boolean(recordedFile&&existsSync(recordedFile))
  const commons=Boolean(recordedPhoto&&hasCredit)
  const source=isRejected?'FALLBACK':local?'LOCAL':commons?'WIKIMEDIA':'FALLBACK'
  if(source==='LOCAL') localCount+=1
  else if(source==='WIKIMEDIA') commonsCount+=1
  else fallbackCount+=1
  console.log(`${source}\t${player.id}\t${player.name}`)
  if(!isRejected&&(local||recordedPhoto)&&!hasCredit){
    missingCreditCount+=1
    console.log(`MISSING_CREDIT\t${player.id}\t${player.name}`)
  }
}
console.log(`\nSummary: ${localCount} local, ${commonsCount} Wikimedia, ${fallbackCount} fallback, ${missingCreditCount} missing credits of ${players.length} players.`)
