import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve, extname, sep } from 'node:path'
import { handleApi } from './api.mjs'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}
const port = Number(process.env.PORT || 4173)
createServer(async (req, res) => {
  try {
    if (await handleApi(req, res)) return
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
    const pathname = new URL(req.url, 'http://localhost').pathname
    const file = resolve(root, pathname === '/' ? 'index.html' : '.' + decodeURIComponent(pathname))
    if (!file.startsWith(resolve(root) + sep)) return res.writeHead(404).end()
    const bytes = await readFile(file)
    res.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(req.method === 'HEAD' ? undefined : bytes)
  } catch (error) {
    if (!res.headersSent) res.writeHead(error.code === 'ENOENT' ? 404 : 500)
    res.end()
  }
}).listen(port, process.env.HOST || '127.0.0.1', () => console.log('Forma listening on port ' + port))
