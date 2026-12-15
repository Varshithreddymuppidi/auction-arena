import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { reactionKeys } from './src/domain/rankMemes.ts'
import { join } from 'node:path'
import { publicPage, publicRoutes, type PublicPage } from './src/domain/publicRoutes.ts'
import { renderPage, footer } from './src/site/render.tsx'

const production = 'https://auction-arena-production-226e4545.up.railway.app'

export default defineConfig(({ mode, command }) => {
  const productionBuild = command === 'build' && mode === 'production'
  const env = loadEnv(mode, process.cwd(), '')
  if (productionBuild && env.POSTHOG_KEY && !env.POSTHOG_KEY.startsWith('phc_')) {
    throw new Error('POSTHOG_KEY must be a public project token')
  }
  const site = new URL(env.SITE_ORIGIN || production)
  if (!/^https?:$/.test(site.protocol)) throw new Error('Invalid SITE_ORIGIN')
  const head = readFileSync('index.html', 'utf8').split('<!-- page metadata -->')[0]
  const render = (slug: PublicPage) => renderPage(slug, site.origin, head)

  return {
    plugins: [react(), {
      name: 'public-pages',
      transformIndexHtml(html) {
        return html.replaceAll(production, site.origin).replace('<!-- public links -->', footer)
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const slug = publicPage(req.url?.split('?')[0] ?? '')
          if (!slug) return next()
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(render(slug))
        })
      },
      generateBundle() {
        for (const slug of Object.keys(publicRoutes) as PublicPage[]) {
          this.emitFile({ type: 'asset', fileName: slug + '.html', source: render(slug) })
        }
      },
      writeBundle(options) {
        const dir = options.dir
        if (dir) {
          const missing = reactionKeys.filter(key => !['mp4', 'webm'].some(ext => {
            const file = statSync(join(dir, 'memes', key + '.' + ext), { throwIfNoEntry: false })
            return file?.isFile() && file.size > 0
          }))
          if (missing.length) this.warn('Missing rank videos in dist/memes: ' + missing.join(', ') +
            '. Add licensed .mp4 or .webm files to public/memes/ and rebuild.')
        }
        if (site.origin === production || !options.dir) return
        for (const name of ['sitemap.xml', 'robots.txt']) {
          const path = join(options.dir, name)
          writeFileSync(path, readFileSync(path, 'utf8').replaceAll(production, site.origin))
        }
      },
    }],
    define: {
      __POSTHOG_KEY__: JSON.stringify(productionBuild ? env.POSTHOG_KEY || '' : ''),
      __POSTHOG_HOST__: JSON.stringify(env.POSTHOG_HOST || ''),
      __SENTRY_DSN__: JSON.stringify(productionBuild ? env.SENTRY_FRONTEND_DSN || env.SENTRY_DSN || '' : ''),
    },
    server: {
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:3001',
          changeOrigin: true,
        },
        '/ws': {
          target: 'ws://127.0.0.1:3001',
          ws: true,
          changeOrigin: true,
        },
      },
    },
  }
})
