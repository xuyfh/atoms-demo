import { randomBytes, randomUUID } from 'node:crypto'
import { Resolver } from 'node:dns/promises'
import { domainToASCII } from 'node:url'

const minute = 60_000
const refresh = 10 * minute
const validity = 30 * minute
const proofPrefix = 'forma-site-verification='
const txtHost = (name) => '_forma.' + name
function fail(status, message) {
  throw Object.assign(Error(message), { status })
}

// A single host only. Never let a URL parser discard a port, path or credentials,
// or turn escaped delimiters into an otherwise valid hostname.
function hostname(value) {
  if (typeof value !== 'string' || /[^\p{L}\p{M}\p{N}.\-]/u.test(value)) return ''
  const host = domainToASCII(value).toLowerCase().replace(/\.$/, '')
  const labels = host.split('.')
  if (
    host.length > 253 ||
    labels.length < 2 ||
    !labels.every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) ||
    !/[a-z]/.test(labels.at(-1)) ||
    /(?:^|\.)(?:localhost|local|internal|home\.arpa|invalid)$/.test(host)
  )
    return ''
  return host
}

export function createDomains(
  db,
  {
    target = '',
    origin = '',
    readRevision,
    broadcast,
    recheck,
    resolver = new Resolver({ timeout: 2500, tries: 2 }),
    now = Date.now,
  },
) {
  const destination = hostname(target)
  if (target && !destination) throw Error('FORMA_DOMAIN_TARGET 必须是公网 CNAME 目标主机名。')
  const consoleHost = origin ? hostname(new URL(origin).hostname) : ''
  db.exec(
    'CREATE TABLE IF NOT EXISTS live_apps (' +
      'project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, version INTEGER NOT NULL, updated INTEGER NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS app_domains (' +
      'id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,' +
      'host TEXT NOT NULL, proof TEXT NOT NULL, verified INTEGER, destination TEXT, UNIQUE(project, host));' +
      'CREATE UNIQUE INDEX IF NOT EXISTS domain_claim ON app_domains(host) WHERE verified IS NOT NULL;',
  )
  const release = db.prepare('SELECT version, updated FROM live_apps WHERE project=?')
  const list = db.prepare('SELECT * FROM app_domains WHERE project=? ORDER BY rowid DESC')
  const domain = db.prepare('SELECT * FROM app_domains WHERE project=? AND id=?')
  const match = db.prepare(
    'SELECT project FROM app_domains JOIN live_apps USING(project) WHERE host=? AND verified IS NOT NULL AND destination=? AND verified>?',
  )
  const changed = (id) => broadcast(id, { type: 'domains' })
  const reserved = (host) => !host || host === destination || host === consoleHost
  const active = (row) =>
    !reserved(row.host) &&
    !!destination &&
    row.destination === destination &&
    row.verified !== null &&
    row.verified > now() - validity
  const state = (id, owner) => ({
    publication: release.get(id) || null,
    target: destination,
    domains: list
      .all(id)
      .filter((row) => owner || active(row))
      .map((row) => ({
        id: row.id,
        hostname: row.host,
        verified: active(row),
        ...(owner ? { txt: txtHost(row.host), value: row.proof } : {}),
      })),
  })

  // Re-read the database on every request, even when a reverse proxy still
  // has a cached certificate. No DNS calls on the TLS authorization path.
  function projectFor(input) {
    const name = hostname(input)
    if (!destination || reserved(name)) return
    return match.get(name, destination, now() - validity)?.project
  }
  function published(id) {
    const snapshot = release.get(id)
    return snapshot ? (readRevision(id, snapshot.version) ?? null) : null
  }
  function lookup(name) {
    const project = projectFor(name)
    return project ? published(project) : null
  }

  let closed = false
  async function verify(row, req) {
    // Require both proofs. A dangling CNAME alone can never claim a host.
    const results = await Promise.allSettled([
      resolver.resolveTxt(txtHost(row.host) + '.'),
      resolver.resolveCname(row.host + '.'),
    ])
    if (req && !(await recheck(req, row.project))) fail(403, '权限已变更，请刷新项目。')
    if (closed) return
    const current = domain.get(row.project, row.id)
    if (!current || current.verified !== row.verified || current.destination !== row.destination)
      fail(409, '域名状态已变更，请刷新后重试。')

    const [txt, cname] = results
    const missing = (answer) =>
      answer.status === 'rejected' && ['ENOTFOUND', 'ENODATA'].includes(answer.reason?.code)
    const validOwner = txt.status === 'fulfilled' && txt.value.some((parts) => parts.join('') === row.proof)
    const validCname =
      cname.status === 'fulfilled' && cname.value.length === 1 && hostname(cname.value[0]) === destination
    const transient = results.some((answer) => answer.status === 'rejected' && !missing(answer))
    if (!validOwner || !validCname) {
      const mismatch =
        (!validOwner && (txt.status === 'fulfilled' || missing(txt))) ||
        (!validCname && (cname.status === 'fulfilled' || missing(cname)))
      if (!mismatch && transient) fail(503, 'DNS 查询暂时不可用，请稍后重试。')
      if (current.verified !== null) {
        db.prepare('UPDATE app_domains SET verified=NULL,destination=NULL WHERE id=?').run(row.id)
        changed(row.project)
      }
      fail(
        422,
        !validOwner
          ? '未找到匹配的 TXT 验证记录，请核对内容并等待 DNS 生效。'
          : 'CNAME 未指向指定目标，请核对记录并关闭代理。',
      )
    }

    // Pending challenges are independent. Merely adding a hostname cannot
    // reserve it or block its actual owner. Only one verified claim can win.
    const prior = db
      .prepare('SELECT * FROM app_domains WHERE host=? AND verified IS NOT NULL AND id<>?')
      .get(row.host, row.id)
    if (prior && txt.value.some((parts) => parts.join('') === prior.proof))
      fail(409, '此域名已绑定其他项目，请先移除原来的 TXT 验证记录。')
    db.exec('BEGIN IMMEDIATE')
    try {
      if (prior) db.prepare('UPDATE app_domains SET verified=NULL,destination=NULL WHERE id=?').run(prior.id)
      db.prepare('UPDATE app_domains SET verified=?,destination=? WHERE id=?').run(now(), destination, row.id)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    if (prior) changed(prior.project)
    if (!active(row)) changed(row.project)
  }

  // Expired proofs fail closed, including after a long server outage. A DNS
  // timeout keeps the last good proof only until its original expiry.
  let checking = false
  async function refreshDomains() {
    if (checking || closed || !destination) return
    checking = true
    try {
      const rows = db
        .prepare('SELECT * FROM app_domains WHERE verified IS NOT NULL AND destination=? AND verified<=?')
        .all(destination, now() - refresh)
      for (let i = 0; i < rows.length && !closed; i += 4) {
        await Promise.allSettled(
          rows
            .slice(i, i + 4)
            .filter((row) => !reserved(row.host))
            .map((row) => verify(row)),
        )
      }
    } finally {
      checking = false
    }
  }
  const timer = destination ? setInterval(() => void refreshDomains().catch(() => {}), minute).unref() : null
  function close() {
    closed = true
    clearInterval(timer)
    resolver.cancel?.()
  }
  async function route({ req, method, parts, body, user, role }) {
    const [root, project, resource, action, task] = parts
    if (root !== 'projects' || resource !== 'domains') return
    if (!user || !role) fail(403, '当前账号没有该项目的访问权限。')
    if (parts.length === 3 && method === 'GET') return state(project, role === 'owner')
    if (role !== 'owner') fail(403, '只有项目所有者可以发布应用和管理域名。')
    if (parts.length === 4 && action === 'publication' && method === 'PUT') {
      const version = body?.version
      if (!Number.isSafeInteger(version) || version < 1) fail(400, '请选择有效版本。')
      if (!readRevision(project, version)) fail(404, '该版本不存在。')
      db.prepare(
        'INSERT INTO live_apps(project,version,updated) VALUES(?,?,?) ON CONFLICT(project) DO UPDATE SET version=excluded.version,updated=excluded.updated',
      ).run(project, version, now())
    } else if (parts.length === 4 && action === 'publication' && method === 'DELETE') {
      db.prepare('DELETE FROM live_apps WHERE project=?').run(project)
    } else if (parts.length === 3 && method === 'POST') {
      const name = hostname(typeof body?.hostname === 'string' ? body.hostname.trim() : '')
      if (reserved(name) || name.split('.').length < 3 || txtHost(name).length > 253)
        fail(400, '请输入独立子域名，如 app.example.com。请勿包含协议、端口、路径或通配符。')
      const inserted = db
        .prepare(
          'INSERT INTO app_domains(id,project,host,proof) VALUES(?,?,?,?) ON CONFLICT(project,host) DO NOTHING',
        )
        .run(randomUUID(), project, name, proofPrefix + randomBytes(24).toString('hex'))
      if (!inserted.changes) fail(409, '这个域名已添加到项目。')
    } else if (parts.length === 4 && method === 'DELETE') {
      if (!db.prepare('DELETE FROM app_domains WHERE project=? AND id=?').run(project, action).changes)
        fail(404, '域名不存在。')
    } else if (parts.length === 5 && task === 'verify' && method === 'POST') {
      const row = domain.get(project, action)
      if (!row) fail(404, '域名不存在。')
      if (!destination) fail(409, '当前服务器尚未配置公网 CNAME 目标。')
      if (reserved(row.host)) fail(409, '请选择独立于工作台与 CNAME 目标的域名。')
      if (!req || !recheck) fail(403, '无法核对域名管理权限。')
      await verify(row, req)
      return state(project, true)
    } else fail(404, '没有对应的域名操作。')
    changed(project)
    return state(project, true)
  }
  return { route, lookup, allowed: (name) => !!projectFor(name), published, close }
}
