import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { publicPage, publicRoutes, type PublicPage } from '../src/domain/publicRoutes.ts'
import { renderPage } from '../src/site/render.tsx'
import { pages } from '../src/site/content.ts'

const origin = 'https://auction-arena-production-226e4545.up.railway.app'
const routes = Object.keys(publicRoutes) as PublicPage[]

test('static pages have unique metadata, navigation and no game bootstrap', () => {
  const titles = new Set()
  const descriptions = new Set()
  for (const slug of routes) {
    const html = renderPage(slug, origin, '<html><head>')
    expect(publicPage('/' + slug)).toBe(slug)
    expect(publicPage('/' + slug + '/')).toBe(slug)
    expect(html).toContain('<h1>')
    expect(html).toContain('rel="canonical" href="' + origin + '/' + slug + '"')
    expect(html).toContain('property="og:url" content="' + origin + '/' + slug + '"')
    expect(html).not.toMatch(/main\.tsx|WebSocket|PRIVATE_CREDENTIAL|__POSTHOG_KEY__/)
    expect(html.includes('noindex')).toBe(!!pages[slug].draft)
    titles.add(html.match(/<title>(.*?)<\/title>/)?.[1])
    descriptions.add(html.match(/name="description" content="([^"]+)"/)?.[1])
    for (const path of routes) expect(html).toContain('href="/' + path + '"')
  }
  for (const values of [titles, descriptions]) {
    expect(values.has(undefined)).toBe(false)
    expect(values.size).toBe(routes.length)
  }
  for (const path of ['/', '/api/stats', '/ws', '/assets/index.js', '/?room=ABC123']) {
    expect(publicPage(path)).toBeUndefined()
  }
})

test('sitemap lists only ready pages and home', () => {
  const xml = readFileSync('public/sitemap.xml', 'utf8')
  const urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1])
  expect(urls).toEqual([origin + '/', ...routes.filter(slug => !pages[slug].draft).map(slug => origin + '/' + slug)])
})

test.each([
  ['players', 466, 70],
  ['mini-auction-players', 282, 39],
  ['mega-auction-players', 466, 70],
] as const)('%s contains the complete roster before JavaScript', (slug, count, sets) => {
  const html = renderPage(slug, origin, '')
  const names = [...html.matchAll(/<li [^>]*><strong>([^<]+)<\/strong>/g)].map(match => match[1])
  expect(names).toHaveLength(count)
  expect(new Set(names).size).toBe(count)
  const codes = [...html.matchAll(/data-set="([^"]+)"/g)].map(match => match[1])
  expect(new Set(codes).size).toBe(sets)
  if (slug === 'mega-auction-players') {
    expect(codes.slice(0, 24)).toEqual(['MI1', 'MI2', 'MO1', 'MO2'].flatMap(code => Array(6).fill(code)))
  }
})
