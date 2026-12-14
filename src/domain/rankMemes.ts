const reactions = {
  first: ['Auction champion', 'They came with a shortlist. I came with the script.'],
  second: ['Almost legendary', 'One more bid and this would be my victory speech.'],
  middle: ['Perfectly balanced', 'Exactly where I planned to finish. Please don’t check the group chat.'],
  'third-last': ['Master tactician', 'My five-year plan is still in year one.'],
  'second-last': ['Narrow escape', 'I would like to thank the one team that made this possible.'],
  last: ['Table supporter', 'Someone had to hold the whole table up.'],
} as const

export const reactionKeys = Object.keys(reactions)

export function rankMeme(rank: number, total: number) {
  if (!Number.isInteger(rank) || !Number.isInteger(total) || rank < 1 || rank > total) {
    throw new RangeError('Expected a one-based rank within the participant count')
  }
  const key = rank === 1 ? 'first'
    : rank === total ? 'last'
    : total >= 4 && rank === 2 ? 'second'
    : total >= 4 && rank === total - 1 ? 'second-last'
    : total >= 6 && rank === total - 2 ? 'third-last'
    : 'middle'
  const [title, caption] = reactions[key]
  return { key, title, caption, src: '/memes/' + key + '.mp4', webm: '/memes/' + key + '.webm' }
}
