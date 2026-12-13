import { publicRoutes } from '../domain/publicRoutes.ts'

export function PublicFooter() {
  return <footer className="site-footer">
    <nav aria-label="Auction Arena information">
      {Object.entries(publicRoutes).map(([slug, label]) => <a key={slug} href={'/' + slug}>{label}</a>)}
    </nav>
  </footer>
}
