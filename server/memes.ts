import { createReadStream, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { pipeline } from 'node:stream'

// Support browser seeking without buffering entire clips in the server.
export function serveMeme(req: IncomingMessage, res: ServerResponse, dist: string, pathname: string) {
  const name = /^\/memes\/([a-z-]+\.(?:mp4|webm))$/.exec(pathname)?.[1]
  const file = name && join(dist, 'memes', name)
  const stat = file && statSync(file, { throwIfNoEntry: false })
  if (!file || !stat || !stat.isFile() || !stat.size) {
    res.writeHead(404, { 'Cache-Control': 'no-store' }).end()
    return
  }
  const size = stat.size
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  const start = !range ? 0 : range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range?.[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1
  if (start > end || (range && !range[1] && !range[2])) {
    res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
    return
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': file.endsWith('.webm') ? 'video/webm' : 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1,
    ...(range && { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size }),
  })
  if (req.method === 'HEAD') res.end()
  else pipeline(createReadStream(file, { start, end }), res, () => {})
}
