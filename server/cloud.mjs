import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MAX_HTML } from '../src/limits.mjs'
import { createAccess } from './cloud-access.mjs'
import { createData } from './cloud-data.mjs'
import { createDomains } from './cloud-domains.mjs'
import { createLive } from './cloud-live.mjs'
import { fail, responseBudget } from './live-merge.mjs'

const prefix = '/api/cloud/'
const site = '/view.html?site=1'
const asset = /^\/assets\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*\.(?:js|css|svg|png|webp|avif|woff2?)$/
const json = (res, status, payload) => {
  const text = JSON.stringify(payload)
  res
    .writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    })
    .end(text)
  return true
}

function bodyLimit([category, id, section, action, ...rest], method) {
  // A UTF-8 byte may arrive as six ASCII bytes (\uXXXX). The domain
  // validators separately measure decoded HTML, records and edit batches.
  const metadata = 16 * 1024
  if (category !== 'projects') return metadata
  if ((!id && method === 'POST') || (id && !section && method === 'PUT')) return 6 * MAX_HTML + metadata
  if (section === 'live' && action === 'changes' && !rest.length) return responseBudget + metadata
  if (section === 'data') return 6 * 65536 + metadata
  return metadata
}

async function readJson(req, limit) {
  if (
    !/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(
      req.headers['content-type'] || '',
    ) ||
    (req.headers['content-encoding'] || 'identity') !== 'identity'
  )
    fail(415, '请使用 UTF-8 JSON 请求。')
  let size = 0
  const chunks = []
  const tooLarge = () => fail(413, '请求内容过大，请减少提交内容。')
  if (Number(req.headers['content-length']) > limit) tooLarge()
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > limit) tooLarge()
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)))
    if (body !== null && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {}
  fail(400, '请提交有效的 JSON 对象。')
}

function createEvents(access) {
  const rooms = new Map()
  const frame = (event) => 'data: ' + JSON.stringify(event) + '\n\n'
  function broadcast(id, event) {
    const clients = rooms.get(id)
    if (!clients) return
    let changed = event?.type === 'presence'
    const message = event ? frame(event) : ': keep-alive\n\n'
    for (const client of clients) {
      const { req, res, userId } = client
      if (res.destroyed || res.writableEnded || res.writableNeedDrain) {
        clients.delete(client)
        res.destroy()
        changed = true
      } else if (access.user(req)?.id !== userId || !access.member(id, userId)) {
        clients.delete(client)
        res.end(frame({ type: 'revoked' }))
        changed = true
      } else if (event?.type !== 'presence') res.write(message)
    }
    if (!clients.size) rooms.delete(id)
    else if (changed) {
      const online = [...new Set(Array.from(clients, (c) => c.userId))]
      const presence = frame({ type: 'presence', online })
      for (const { res } of clients) res.write(presence)
    }
  }
  function connect({ req, res, parts, user }) {
    const id = parts[1]
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    })
    const clients = rooms.get(id) ?? new Set()
    const client = { req, res, userId: user.id }
    rooms.set(id, clients)
    clients.add(client)
    res.once('close', () => {
      if (clients.delete(client)) broadcast(id, { type: 'presence' })
    })
    broadcast(id, { type: 'presence' })
    return true
  }
  function heartbeat() {
    for (const id of rooms.keys()) broadcast(id)
  }
  const timer = setInterval(heartbeat, 15000).unref()
  function close() {
    clearInterval(timer)
    for (const clients of rooms.values()) {
      for (const { res } of clients) res.end()
      clients.clear()
    }
    rooms.clear()
  }
  return { connect, broadcast, heartbeat, close }
}

function ask(req, res, domains, base) {
  // Only Caddy's direct, local request. Reject forwarded requests even if
  // the proxy is on loopback and strips the client's Host header.
  const { headers, socket } = req
  if (
    req.method !== 'GET' ||
    socket.remoteAddress !== '127.0.0.1' ||
    headers.host !== '127.0.0.1:' + socket.localPort ||
    Object.keys(headers).some((key) =>
      /^(?:origin$|forwarded$|via$|x-forwarded-|x-real-ip$|sec-fetch-)/.test(key),
    )
  )
    fail(404, '没有此接口。')
  const query = new URL(req.url, base).searchParams
  if (query.size !== 1 || !domains.allowed(query.get('domain'))) fail(403, '域名未启用。')
  res.writeHead(204, { 'Cache-Control': 'no-store' }).end()
  return true
}

function customHost(req, res, domains, host, path) {
  const name = host.replace(/:443$/, '')
  if (req.method !== 'GET' || !domains.allowed(name)) fail(404, '此站点未上线。')
  if (path === '/api/cloud/site') {
    const app = domains.lookup(name)
    if (!app) fail(404, '此站点未上线。')
    return json(res, 200, app)
  }
  if (path === '/' || path === '/view.html') {
    if (req.url !== site) {
      res.writeHead(302, { Location: site, 'Cache-Control': 'no-store' }).end()
      return true
    }
    req.url = site
    return false
  }
  // Compare the raw path before any URL decoding or path normalization.
  // Only flat bundle files may fall through to the ordinary static server.
  if (path === '/mark.svg' || asset.test(path)) return false
  fail(404, '没有此页面。')
}

export function createCloud({ origin, filename, target = '', resolver }) {
  const base = new URL(origin)
  const secure = base.protocol === 'https:'
  if (
    base.href !== base.origin + '/' ||
    (!secure && (base.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)))
  )
    throw Error('FORMA_ORIGIN 必须是 HTTPS 站点地址或本机 HTTP 地址。')
  if (filename !== ':memory:') {
    mkdirSync(dirname(filename), { recursive: true, mode: 0o700 })
    closeSync(openSync(filename, 'a', 0o600))
  }
  const db = new DatabaseSync(filename)
  let closed = false,
    events,
    domains
  function close() {
    if (closed) return
    closed = true
    events?.close()
    domains?.close()
    db.close()
  }
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
    const broadcast = (id, event) => events.broadcast(id, event)
    const access = createAccess(db, { broadcast, secure })
    events = createEvents(access)
    const revision = db.prepare('SELECT html,name FROM versions WHERE project_id=? AND version=?')
    const readRevision = (id, version) => revision.get(id, version) ?? null
    const recheck = (req, id) => !closed && access.member(id, access.user(req)?.id) === 'owner'
    const live = createLive(db, { broadcast, readRevision })
    const data = createData(db, { broadcast })
    domains = createDomains(db, { target, origin, resolver, broadcast, readRevision, recheck })

    function authorization(req, parts) {
      const user = access.user(req)
      if (!user && ['projects', 'join'].includes(parts[0])) fail(401, '请先登录。')
      const role = parts[0] === 'projects' && parts[1] ? access.member(parts[1], user?.id) : null
      if (parts[0] === 'projects' && parts[1] && !role) fail(403, '当前账号没有该项目的访问权限。')
      return { user, role }
    }
    async function handle(req, res) {
      try {
        if (closed) fail(503, '服务正在关闭。')
        const { method, headers } = req
        const host = (headers.host ?? '').toLowerCase()
        const path = req.url.split('?', 1)[0]
        if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\'))
          fail(400, '请求地址不正确。')
        if (path === '/api/cloud/tls') return ask(req, res, domains, base)
        if (host !== base.host) return customHost(req, res, domains, host, path)
        if (path === '/view.html' && new URL(req.url, base).searchParams.has('site'))
          fail(404, '此站点未上线。')
        if (path !== '/api/cloud' && !path.startsWith(prefix)) return false
        const parts = path.slice(prefix.length).split('/')
        if (parts.some((part) => !part)) fail(404, '没有此接口。')
        if (method === 'GET' && parts.length === 2 && parts[0] === 'live') {
          const published = domains.published(parts[1])
          if (!published) fail(404, '该作品尚未发布或已下线。')
          return json(res, 200, published)
        }
        if ((method !== 'GET' || headers.origin !== undefined) && headers.origin !== base.origin)
          fail(403, '请从工作台发起请求。')
        if (!['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) fail(405, '请求方法不支持。')
        if (method !== 'GET') authorization(req, parts)
        const body = method === 'GET' ? undefined : await readJson(req, bodyLimit(parts, method))
        // A session may have expired, or a moderator may have removed an
        // editor while a large upload was still in progress.
        if (closed) fail(503, '服务正在关闭。')
        const ctx = { req, res, method, parts, body, ...authorization(req, parts) }
        if (method === 'GET' && parts.length === 3 && parts[0] === 'projects' && parts[2] === 'events')
          return events.connect(ctx)
        let result = live(ctx) ?? data(ctx) ?? (await domains.route(ctx)) ?? (await access.route(ctx))
        if (result === undefined) fail(404, '没有此接口。')
        if (parts[0] === 'session') result = { ...result, transport: 'sse' }
        if (res.hasHeader('Set-Cookie')) events.heartbeat()
        return json(res, 200, result)
      } catch (error) {
        if (!req.complete) req.resume()
        if (res.headersSent || res.destroyed) {
          res.end()
          return true
        }
        if (Number.isInteger(error.status) && error.status >= 400 && error.status <= 599)
          return json(res, error.status, { error: error.message })
        return json(res, 500, { error: '协作服务暂时不可用，请稍后重试。' })
      }
    }
    return { handle, close }
  } catch (error) {
    close()
    throw error
  }
}
