import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve, extname, sep } from 'node:path'
import { handleShare } from './share-storage.mjs'
import { handleApi } from './api.mjs'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
}
let cli
let teamAvailable = false
if (process.argv.includes('--codex')) {
  const { codex, loggedIn, supportsTeam } = await import('./codex.mjs')
  if (!(await loggedIn())) throw Error('请先安装 Codex CLI，运行 codex login 登录，再启动本机工作台。')
  cli = codex
  teamAvailable = await supportsTeam().catch(() => false)
}
const host = cli ? '127.0.0.1' : process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 4173)
createServer(async (req, res) => {
  try {
    if (cli) {
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'")
      res.setHeader('X-Frame-Options', 'DENY')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
    }
    if (cli && (await handleShare(req, res))) return
    if (await handleApi(req, res, cli, teamAvailable)) return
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
}).listen(port, host, () =>
  console.log('Forma' + (cli ? ' · Codex CLI' : '') + ' http://' + host + ':' + port + '/'),
)
