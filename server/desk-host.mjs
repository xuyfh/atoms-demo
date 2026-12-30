import { createServer } from 'node:http'
import { randomUUID, createHmac } from 'node:crypto'
import { readFileSync, lstatSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createDeskRunner } from './desk-runner.mjs'
import { createCoordinator } from './desk-coordinator.mjs'

const host = '127.0.0.1:4198'
const local = 'http://' + host
const site = 'https://forma-studio-team-0o2rsu.chummy-cedar-3514.chatgpt.site'
const assets = new Map([
  ['/', ['text/html', 'desk-host.html']],
  ['/host.js', ['application/javascript', 'desk-ui.js']],
  ['/host.css', ['text/css', 'desk-ui.css']],
])
const load = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
const controls = new Set(['pause', 'resume', 'revoke', 'invite'])
const actions = new Set(['pause', 'revoke', 'invite', 'poll', 'put', 'progress', 'finish'])

export function createDeskHost({ runner, secret, acceptance = false }) {
  const clients = new Set()
  const teamClients = new Set()
  const pending = new Map()
  const send = (res, type, value) => res.write('event: ' + type + '\ndata: ' + JSON.stringify(value) + '\n\n')
  function notify(state) {
    for (const res of clients) send(res, 'snapshot', state)
  }
  // Only the local coordinator chooses an action, payload and destination.
  // The browser relays one signed request. It never receives the pairing key.
  function request(action, payload = {}) {
    const client = teamClients.values().next().value ?? clients.values().next().value
    if (!client || !actions.has(action)) throw Error('控制台已断开。')
    const id = randomUUID()
    const body = JSON.stringify(payload)
    const stamp = String(Date.now())
    const signature =
      stamp +
      '.' +
      createHmac('sha256', secret)
        .update(stamp + '\n' + action + '\n' + body)
        .digest('hex')
    return new Promise((resolve, reject) => {
      function finish(reply) {
        clearTimeout(timer)
        pending.delete(id)
        if (
          reply?.status === 200 &&
          reply.data &&
          typeof reply.data === 'object' &&
          !Array.isArray(reply.data)
        )
          resolve(reply.data)
        else
          reject(
            Error(reply?.status === 403 ? '配对验证失败，请检查主机时间和站点设置。' : '未能连接演示站点。'),
          )
      }
      const timer = setTimeout(finish, 15500)
      pending.set(id, { client, finish })
      send(client, 'request', { id, action, body, signature })
    })
  }
  const coordinator = createCoordinator({ runner, request, notify })
  const timer = setInterval(() => {
    for (const res of clients) res.write(': keep-alive\n\n')
  }, 12000).unref()
  const serve = async (req, res) => {
    const json = (data, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; frame-src " +
        site +
        "; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
    )
    const path = req.url
    const deny = () => json({ error: '仅限本机控制台。' }, 403)
    if (req.headers.host !== host) return deny()
    if (req.method === 'GET' && assets.has(path)) {
      const [type, file] = assets.get(path)
      const data = load(file).replaceAll('%%SITE%%', site)
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
      res.end(data)
      return
    }
    if (req.headers['sec-fetch-site'] !== 'same-origin') return deny()
    if (req.method === 'GET' && (path === '/events' || path === '/events?team=1')) {
      if (req.headers.accept !== 'text/event-stream' || clients.size >= 5) return deny()
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' })
      clients.add(res)
      if (path === '/events?team=1') teamClients.add(res)
      res.once('close', () => {
        clients.delete(res)
        teamClients.delete(res)
        if (!clients.size) coordinator.setConnected(false)
        for (const binding of pending.values()) if (binding.client === res) binding.finish()
      })
      send(res, 'snapshot', coordinator.snapshot())
      if (clients.size === 1) coordinator.setConnected(true)
      return
    }
    if (
      req.method !== 'POST' ||
      req.headers.origin !== local ||
      req.headers['content-type'] !== 'application/json'
    )
      return deny()
    const kind = path.slice(1)
    if (!controls.has(kind) && kind !== 'reply') return deny()
    let raw = ''
    try {
      for await (const chunk of req.setEncoding('utf8')) {
        raw += chunk
        if (raw.length > 512 * 1024) return json({}, 413)
      }
      const data = JSON.parse(raw)
      if (kind === 'reply') {
        const entry = pending.get(data.id)
        if (!entry) return json({}, 410)
        entry.finish(data)
        return json({ ok: true })
      }
      const trial = acceptance && kind === 'invite' && raw === '{"trial":true}'
      if (raw !== '{}' && !trial) return deny()
      const result = await coordinator.control(kind, trial)
      if (kind === 'invite') {
        if (!/^[\w-]{43}$/.test(result?.token) || !Number.isSafeInteger(result.expiresAt)) throw Error()
        return json({ link: site + '/?home#desk=' + result.token, expiresAt: result.expiresAt })
      }
      return json({ ok: true })
    } catch {
      if (!res.headersSent) json({ error: '操作未确认，请检查连接并重试。' }, 503)
    }
  }
  const server = createServer((req, res) => {
    void serve(req, res).catch(() => res.destroy())
  })
  server.shutdown = () => {
    clearInterval(timer)
    server.close()
    coordinator.close()
    for (const res of clients) res.end()
    for (const entry of pending.values()) entry.finish()
    server.closeAllConnections()
  }
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = join(homedir(), '.forma', 'desk')
  const file = join(dir, 'key')
  for (const name of [dir, file]) {
    const stat = lstatSync(name)
    if (
      (name === dir ? !stat.isDirectory() : !stat.isFile()) ||
      stat.uid !== process.getuid() ||
      stat.mode & 0o077
    )
      throw Error('请检查本机通道目录及配对文件权限。')
  }
  const secret = readFileSync(file, 'utf8').trim()
  if (!/^[\w-]{43}$/.test(secret)) throw Error('请检查配对配置。')
  const server = createDeskHost({
    runner: createDeskRunner({ dir, secret }),
    secret,
    acceptance: process.argv.includes('--acceptance'),
  })
  server.listen(4198, '127.0.0.1', () => console.log('Forma 演示控制台 ' + local))
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => server.shutdown())
}
