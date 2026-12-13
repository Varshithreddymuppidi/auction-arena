import retainedClassification from './retained-set-classification.json' with { type: 'json' }
import type { Player, PlayerCategory } from '../domain/types.ts'

const marqueeSets = [
  ['MI1', 'Indian Marquee 1', ['Virat Kohli', 'Rohit Sharma', 'Jasprit Bumrah', 'Hardik Pandya', 'Shubman Gill', 'Suryakumar Yadav']],
  ['MI2', 'Indian Marquee 2', ['Rishabh Pant', 'KL Rahul', 'Shreyas Iyer', 'Sanju Samson', 'Yashasvi Jaiswal', 'Ravindra Jadeja']],
  ['MO1', 'Overseas Marquee 1', ['David Miller', 'Nicholas Pooran', 'Heinrich Klaasen', 'Jos Buttler', 'Rashid Khan', 'Pat Cummins']],
  ['MO2', 'Overseas Marquee 2', ['Mitchell Marsh', 'Sunil Narine', 'Josh Hazlewood', 'Phil Salt', 'Jofra Archer', 'Kagiso Rabada']],
] as const

const roles = [
  ['BA', 'batters'], ['AL', 'all-rounders'], ['WK', 'wicketkeepers'],
  ['FA', 'fast bowlers'], ['SP', 'spinners'],
] as const
const categories = [
  ['CI', 'Capped Indian'], ['CO', 'Capped Overseas'],
  ['UI', 'Uncapped Indian'], ['UO', 'Uncapped Overseas'],
] as const

type RoleCode = typeof roles[number][0]
type RetainedEvidence = readonly [role: RoleCode, capped: boolean, sources: string, iplMatches?: number]
const retainedById = retainedClassification as unknown as Partial<Record<string, RetainedEvidence>>

export function officialSetCode(player: Player): string | undefined {
  const raw = player.set?.trim()
  return raw?.match(/^[a-z]+\d+/i)?.[0].toUpperCase() ?? raw
}

export function isMarqueeSet(code: string | undefined): boolean {
  return marqueeSets.some(([id]) => id === code)
}

export function auctionSetName(code: string): string {
  const marquee = marqueeSets.find(([id]) => id === code)
  if (marquee) return marquee[1]
  const scratch = /^(CI|CO|UI|UO)(BA|AL|WK|FA|SP)(\d+)$/.exec(code)
  const mini = /^(U?)(BA|AL|WK|FA|SP)(\d+)$/.exec(code)
  const match = scratch ?? mini
  if (match) {
    const category = scratch
      ? categories.find(([id]) => id === match[1])?.[1]
      : match[1] ? 'Uncapped' : 'Capped'
    return `${category} ${roles.find(([id]) => id === match[2])?.[1]} ${match[3]}`
  }
  return code
}

export function allocateMiniSets(pool: Player[]): Player[] {
  return [
    ...pool.filter(player => !player.category.startsWith('Uncapped')),
    ...pool.filter(player => player.category.startsWith('Uncapped')),
  ]
}

function roleCode(player: Player): RoleCode | undefined {
  switch (player.role) {
    case 'Batter': return 'BA'
    case 'All-rounder': return 'AL'
    case 'WK-Batter': return 'WK'
    case 'Bowler': {
      const set = officialSetCode(player)
      if (/^U?SP/.test(set ?? '') || /spin|break|orthodox/i.test(player.bowling)) return 'SP'
      if (/^U?FA/.test(set ?? '') || /fast|medium/i.test(player.bowling)) return 'FA'
    }
  }
}

export function classifyForScratch(player: Player): { category: PlayerCategory | undefined; role: RoleCode | undefined } {
  if (player.category !== 'Retained squad') return { category: player.category, role: roleCode(player) }
  const verified = retainedById[player.id]
  if (!verified || player.overseas === undefined) {
    return { category: undefined, role: verified?.[0] }
  }
  const [role, capped] = verified
  const category = (capped ? 'Capped' : 'Uncapped') + (player.overseas ? ' Overseas' : ' Indian')
  return { category: category as PlayerCategory, role }
}

function rankPlayers(a: Player, b: Player): number {
  const experience = (player: Player) => retainedById[player.id]?.[3] ?? player.matches ?? -1
  return experience(b) - experience(a)
    || (b.rating ?? -1) - (a.rating ?? -1)
    || (Number(officialSetCode(a)?.match(/\d+$/)?.[0] ?? Infinity) - Number(officialSetCode(b)?.match(/\d+$/)?.[0] ?? Infinity))
    || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
}

export function allocateScratchSets(pool: Player[]): Player[] {
  const available = new Map(pool.map(player => [player.id, player]))
  const result: Player[] = []
  for (const [code, , names] of marqueeSets) {
    for (const name of names) {
      const player = [...available.values()].find(candidate => candidate.name === name)
      const overseas = code.startsWith('MO')
      if (!player || player.overseas !== overseas) continue
      if (classifyForScratch(player).category !== (overseas ? 'Capped Overseas' : 'Capped Indian')) continue
      result.push({ ...player, set: code })
      available.delete(player.id)
    }
  }
  const groups = new Map<string, Player[]>()
  for (const player of available.values()) {
    const classification = classifyForScratch(player)
    const category = categories.find(([, label]) => label === classification.category)?.[0]
    const { role } = classification
    if (!category || !role) throw new Error(`Missing Scratch classification for ${player.id}`)
    const key = category + role
    const group = groups.get(key) ?? []
    group.push(player)
    groups.set(key, group)
  }
  const codes = categories.flatMap(([category]) => roles.map(([role]) => category + role))
  for (const code of codes) {
    const group = groups.get(code)?.sort(rankPlayers) ?? []
    group.forEach((player, index) => {
      result.push({ ...player, set: code + (1 + Math.floor(index / 8)) })
    })
  }
  return result
}
