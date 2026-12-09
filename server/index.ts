import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { RoomManager } from './roomManager.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const DIST_DIR = path.join(ROOT_DIR, 'dist')

const MIME_TYPES: Record<string, string> = {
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

export function createAuctionServer() {
  const manager = new RoomManager()

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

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

    // Serve built frontend in production when dist/ exists
    if (existsSync(DIST_DIR)) {
      const requested = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '')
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
    ws.on('message', data => {
      manager.handleMessage(ws, data.toString())
    })
    ws.on('close', () => {
      manager.handleDisconnect(ws)
    })
  })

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
