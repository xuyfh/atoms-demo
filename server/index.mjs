import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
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
const standalone = process.argv.includes('--cloud')
if (cli && standalone) throw Error('独立部署不能启用本机 Codex 执行权限。')
if (standalone && !process.env.FORMA_ORIGIN && host !== '127.0.0.1')
  throw Error('请为公网服务指定 FORMA_ORIGIN。')
const origin = (standalone && process.env.FORMA_ORIGIN) || 'http://127.0.0.1:' + port
if (standalone && host !== '127.0.0.1' && new URL(origin).protocol !== 'https:')
  throw Error('公网协作需要 HTTPS。')
const service =
  cli || standalone
    ? (await import('./cloud.mjs')).createCloud({
        origin,
        filename: process.env.FORMA_DB || resolve(homedir(), '.forma', 'studio.sqlite'),
        target: standalone ? process.env.FORMA_DOMAIN_TARGET || '' : '',
      })
    : null
const server = createServer(async (req, res) => {
  try {
    if (cli) {
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'")
      res.setHeader('X-Frame-Options', 'DENY')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
    }
    if (service && (await service.handle(req, res))) return
    if (standalone && req.url.split('?')[0].startsWith('/api/')) {
      if (req.url === '/api/config')
        return res
          .writeHead(200, { 'Content-Type': 'application/json' })
          .end('{"models":[],"codex":false,"team":false}')
      return res.writeHead(404).end()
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
  console.log(
    'Forma' + (cli ? ' · Codex CLI' : standalone ? ' · Cloud' : '') + ' http://' + host + ':' + port + '/',
  ),
)

server.once('close', () => service?.close())
