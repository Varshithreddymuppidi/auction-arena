import { createServer } from 'node:http'
import { serveMeme } from './memes.ts'
import { createHash, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { errorOptions } from '../src/domain/errorPrivacy.ts'
import * as Sentry from '@sentry/node'
import { RoomManager } from './roomManager.ts'
import { publicPage } from '../src/domain/publicRoutes.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const DIST_DIR = path.join(ROOT_DIR, 'dist')

const MIME_TYPES: Record<string, string> = {
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

function tokensMatch(supplied: string, expected: string): boolean {
  // Hash both sides so timingSafeEqual always compares equal-length buffers.
  const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest()
  const a = digest(supplied), b = digest(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export type AuctionServerOptions = {
  /** Token required for all /api/stats requests. Defaults to $ADMIN_TOKEN. */
  adminToken?: string
}

export function createAuctionServer(options: AuctionServerOptions = {}) {
  const manager = new RoomManager()
  const adminToken = options.adminToken ?? process.env.ADMIN_TOKEN ?? ''

  // Optional server-side error reporting; fail-closed like the client SDK.
  const dsn = process.env.SENTRY_BACKEND_DSN || process.env.SENTRY_DSN
  if (process.env.NODE_ENV === 'production' && dsn && !Sentry.isInitialized()) {
    try {
      Sentry.init({
        dsn, ...errorOptions,
        enableOpenTelemetrySetup: false,
        defaultIntegrations: false,
        integrations: [Sentry.onUncaughtExceptionIntegration(), Sentry.onUnhandledRejectionIntegration()],
      })
    } catch { /* Optional diagnostics must not prevent startup. */ }
  }

  function isStatsAuthorized(req: IncomingMessage): boolean {
    if (adminToken.trim()) {
      const header = req.headers.authorization ?? ''
      const supplied = header.startsWith('Bearer ') ? header.slice(7) : (req.headers['x-admin-token'] as string | undefined) ?? ''
      return supplied.length > 0 && tokensMatch(supplied, adminToken)
    }
    return false
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    // Prevent private auction invitation URLs from being indexed.
if (url.searchParams.has('room')) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
}
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Token')

    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }

    if (req.method === 'GET' && url.pathname === '/api/stats') {
      const wantsDetail = url.searchParams.get('detail') === '1'
      res.setHeader('Cache-Control', 'no-store')
      if (!isStatsAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Unauthorized' }))
        return
      }
      const snapshot = manager.getTelemetrySnapshot()
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(wantsDetail ? { ...snapshot, rooms: manager.getLiveSnapshot() } : snapshot))
      return
    }

    if (req.method === 'GET' && url.pathname.startsWith('/api/rooms/')) {
      const code = decodeURIComponent(url.pathname.slice('/api/rooms/'.length))
      const summary = manager.getRoomSummary(code)
      if (!summary) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Room not found' }))
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(summary))
      return
    }

    if (url.pathname.startsWith('/memes/')) {
      serveMeme(req, res, DIST_DIR, url.pathname)
      return
    }

    // Serve built frontend in production when dist/ exists
    if (existsSync(DIST_DIR)) {
      const page = publicPage(url.pathname)
      const requested = page ? page + '.html' : url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '')
      const candidate = path.resolve(DIST_DIR, requested)
      const safeInsideDist = candidate.startsWith(DIST_DIR + path.sep) || candidate === path.join(DIST_DIR, 'index.html')
      const filePath = safeInsideDist && existsSync(candidate) && statSync(candidate).isFile()
        ? candidate
        : path.join(DIST_DIR, 'index.html')

      const ext = path.extname(filePath)
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' })
      res.end(readFileSync(filePath))
      return
    }

    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Not found' }))
  })

  const wss = new WebSocketServer({ server, path: '/ws' })

  wss.on('connection', ws => {
    manager.telemetry.connectionOpened()
    ws.on('message', data => {
      manager.handleMessage(ws, data.toString())
    })
    ws.on('close', () => {
      manager.handleDisconnect(ws)
    })
  })

  // [METRIC] log line at most once a minute, and only while players are live.
  const metricLogTimer = setInterval(() => manager.logTelemetry(), 60_000)
  metricLogTimer.unref?.()
  server.on('close', () => clearInterval(metricLogTimer))

  return { server, wss, manager }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3001)
  const host = process.env.HOST ?? '0.0.0.0'
  const { server } = createAuctionServer()
  server.listen(port, host, () => {
    console.log(`Auction Arena multiplayer server listening on http://${host}:${port}`)
  })
}
