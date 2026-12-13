export const publicRoutes = {
  players: 'Players',
  'mini-auction-players': 'Mini Auction players',
  'mega-auction-players': 'Mega Auction players',
  'how-to-play': 'How to play',
  'auction-rules': 'Auction rules',
  about: 'About',
  privacy: 'Privacy',
  terms: 'Terms',
  contact: 'Contact',
}
export type PublicPage = keyof typeof publicRoutes

export function publicPage(path: string): PublicPage | undefined {
  const slug = /^\/([a-z-]+)\/?$/.exec(path)?.[1]
  if (slug && Object.prototype.hasOwnProperty.call(publicRoutes, slug)) return slug as PublicPage
}
