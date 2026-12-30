import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { snapshot } from './live-merge.mjs'

const derive = promisify(scrypt)
const day = 86400000
const sessionLifetime = 7 * day
const token = () => randomBytes(32).toString('base64url')
const fingerprint = (value) => createHash('sha256').update(value).digest('hex')
const validToken = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s)
const schema = `
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, login TEXT NOT NULL UNIQUE,
    salt BLOB NOT NULL, password_hash BLOB NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
  CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, version INTEGER NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS versions (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    version INTEGER NOT NULL, name TEXT NOT NULL, html TEXT NOT NULL,
    author_id TEXT NOT NULL REFERENCES users(id), updated INTEGER NOT NULL,
    PRIMARY KEY (project_id,version)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS live_drafts (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    clock INTEGER NOT NULL, saved_clock INTEGER NOT NULL, html TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS members (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL CHECK(role IN ('owner','editor','viewer')),
    PRIMARY KEY (project_id,user_id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS memberships ON members(user_id);
  CREATE UNIQUE INDEX IF NOT EXISTS sole_owner ON members(project_id) WHERE role='owner';
  CREATE TABLE IF NOT EXISTS invites (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    digest TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK(role IN ('editor','viewer')), expires INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS project_invites ON invites(project_id,expires);
`

function fail(status, message) {
  throw Object.assign(Error(message), { status })
}

function credentials(body) {
  const input = body?.name
  if (typeof input !== 'string' || input.length > 256) fail(400, '请填写用户名。')
  const name = input.normalize('NFKC').trim()
  if (!/^[\p{L}\p{N}_.@-]{2,32}$/u.test(name))
    fail(400, '用户名需为 2–32 个字符，可使用字母、数字、点、下划线、连字符和 @。')
  const password = body.password
  if (
    typeof password !== 'string' ||
    password.length > 256 ||
    !password.isWellFormed() ||
    [...password].length < 12 ||
    [...password].length > 128 ||
    !password.trim()
  )
    fail(400, '请使用 12–128 个字符的密码。')
  return { name, login: name.toLowerCase(), password }
}

function collaborator(role) {
  if (role !== 'viewer' && role !== 'editor') fail(400, '请选择编辑者或查看者。')
  return role
}

// All mutations, authorization checks, and optimistic version checks in a
// transaction are synchronous. No database lock spans an async operation.
export function writeTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

// Both the initial upload and explicit live saves append immutable snapshots.
// Call only from a synchronous write transaction with permission already checked.
export function commitSnapshot(db, id, uid, body) {
  const { name, html } = snapshot(body)
  const { version } = db.prepare('SELECT version FROM projects WHERE id=?').get(id)
  if (!Number.isSafeInteger(body.version) || body.version < 0) fail(400, '版本编号无效。')
  if (version !== body.version) fail(409, '项目已有更新，请先查看最新版本。')
  const next = version + 1
  db.prepare(
    'INSERT INTO versions (project_id,version,name,html,author_id,updated) VALUES (?,?,?,?,?,?)',
  ).run(id, next, name, html, uid, Date.now())
  db.prepare('UPDATE projects SET version=? WHERE id=?').run(next, id)
  return { version: next, name }
}

export function createAccess(db, { broadcast, secure }) {
  db.exec(schema)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)
  const cookie = secure ? '__Host-forma_session' : 'forma_local_session'
  function sessionKey(req) {
    const values = (req.headers.cookie || '')
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.startsWith(cookie + '='))
    if (values.length !== 1) return
    const value = values[0].slice(cookie.length + 1)
    if (validToken(value)) return fingerprint(value)
  }
  function setCookie(res, value) {
    const lifetime = value ? sessionLifetime / 1000 : 0
    res.setHeader(
      'Set-Cookie',
      cookie +
        '=' +
        value +
        '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
        lifetime +
        (secure ? '; Secure' : ''),
    )
  }
  function forget(req) {
    const key = sessionKey(req)
    if (key) run('DELETE FROM sessions WHERE digest=?', key)
  }
  function user(req) {
    const key = sessionKey(req)
    if (!key) return null
    const found = get(
      `SELECT u.id,u.name FROM users u JOIN sessions s ON s.user_id=u.id
      WHERE s.digest=? AND s.expires>?`,
      key,
      Date.now(),
    )
    return found ? { ...found } : null
  }
  function member(projectId, userId) {
    if (typeof projectId !== 'string' || typeof userId !== 'string') return null
    return get('SELECT role FROM members WHERE project_id=? AND user_id=?', projectId, userId)?.role ?? null
  }

  // Bound memory consumed by concurrent password verification. The connection
  // address is supplied by Node, never by a caller-controlled forwarding header.
  const attempts = new Map()
  let windowStart = Date.now()
  let deriving = 0
  async function authenticate(req, res, body, register) {
    const { name, login, password } = credentials(body)
    const now = Date.now()
    if (now - windowStart >= 60000) {
      attempts.clear()
      windowStart = now
    }
    const address = req.socket.remoteAddress
    const peer = attempts.get(address) ?? 0
    const entry = 'user:' + login
    const account = attempts.get(entry) ?? 0
    if (peer >= 60 || account >= 8 || deriving >= 4) fail(429, '登录请求过于频繁，请稍后重试。')
    attempts.set(address, peer + 1)
    attempts.set(entry, account + 1)
    const existing = register
      ? undefined
      : get('SELECT id,name,salt,password_hash FROM users WHERE login=?', login)
    const salt = existing?.salt ?? randomBytes(16)
    let hash
    deriving++
    try {
      hash = await derive(password, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 })
    } finally {
      deriving--
    }
    if (!register && (!existing || !timingSafeEqual(existing.password_hash, hash)))
      fail(401, '用户名或密码不正确。')
    const profile = existing ? { id: existing.id, name: existing.name } : { id: randomUUID(), name }
    const value = token()
    writeTransaction(db, () => {
      if (register) {
        const saved = run(
          `INSERT INTO users (id,name,login,salt,password_hash) VALUES (?,?,?,?,?)
          ON CONFLICT(login) DO NOTHING`,
          profile.id,
          name,
          login,
          salt,
          hash,
        )
        if (!saved.changes) fail(409, '该用户名已被使用，请登录或换一个名称。')
      }
      forget(req)
      run('DELETE FROM sessions WHERE expires<=?', Date.now())
      run(
        'INSERT INTO sessions (digest,user_id,expires) VALUES (?,?,?)',
        fingerprint(value),
        profile.id,
        Date.now() + sessionLifetime,
      )
    })
    attempts.delete(entry)
    setCookie(res, value)
    return { user: profile }
  }

  const projectFrom = `FROM projects p
    JOIN versions v ON p.id=v.project_id AND p.version=v.version
    JOIN members m ON m.project_id=p.id WHERE m.user_id=?`
  function project(id, uid) {
    const row = get(
      'SELECT p.id,v.name,m.role,p.version,v.updated,v.html ' + projectFrom + ' AND p.id=?',
      uid,
      id,
    )
    if (!row) fail(403, '你没有此项目的访问权限。')
    return { project: row }
  }
  function save(id, uid, body) {
    commitSnapshot(db, id, uid, body)
    return project(id, uid)
  }

  async function route({ req, res, method, parts, body, user: profile }) {
    const [category, id, section, item] = parts
    if (parts.length === 1) {
      if (category === 'session' && method === 'GET') return { user: profile }
      if ((category === 'login' || category === 'register') && method === 'POST')
        return authenticate(req, res, body, category === 'register')
      if (category === 'logout' && method === 'POST') {
        forget(req)
        setCookie(res, '')
        return { ok: true }
      }
    }
    if (category !== 'projects' && category !== 'join') return
    if (!profile) fail(401, '请先登录。')
    const uid = profile.id

    if (parts.length === 1 && category === 'join' && method === 'POST') {
      const joined = writeTransaction(db, () => {
        const invitation =
          validToken(body?.token) &&
          get(
            'SELECT project_id,role,digest FROM invites WHERE digest=? AND expires>?',
            fingerprint(body.token),
            Date.now(),
          )
        if (!invitation) fail(410, '邀请已失效，请联系项目所有者重新邀请。')
        const pid = invitation.project_id
        if (member(pid, uid)) fail(409, '你已是该项目的成员。')
        run('DELETE FROM invites WHERE digest=?', invitation.digest)
        run('INSERT INTO members (project_id,user_id,role) VALUES (?,?,?)', pid, uid, invitation.role)
        return project(pid, uid)
      })
      broadcast(joined.project.id, { type: 'members' })
      return joined
    }
    if (category !== 'projects') return
    if (parts.length === 1) {
      if (method === 'GET')
        return {
          projects: all(
            'SELECT p.id,v.name,m.role,p.version,v.updated ' + projectFrom + ' ORDER BY v.updated DESC',
            uid,
          ),
        }
      if (method === 'POST') {
        return writeTransaction(db, () => {
          const pid = randomUUID()
          run('INSERT INTO projects (id,version) VALUES (?,0)', pid)
          run("INSERT INTO members (project_id,user_id,role) VALUES (?,?,'owner')", pid, uid)
          return save(pid, uid, { name: body?.name, html: body?.html, version: 0 })
        })
      }
      return
    }

    function permitted(min = 'viewer') {
      const role = member(id, uid)
      if (!role || (min === 'owner' && role !== 'owner') || (min === 'editor' && role === 'viewer'))
        fail(403, '你没有执行此操作的权限。')
      return role
    }
    if (parts.length === 2) {
      if (method === 'GET') return project(id, uid)
      if (method === 'PUT') {
        const saved = writeTransaction(db, () => {
          permitted('editor')
          if (get('SELECT 1 FROM live_drafts WHERE project_id=?', id))
            fail(409, '此项目已启用实时协作，请在协作编辑器中保存版本。')
          return save(id, uid, body)
        })
        broadcast(id, { type: 'revision', version: saved.project.version, userId: uid })
        return saved
      }
      return
    }
    if (section === 'versions' && method === 'GET') {
      permitted()
      if (parts.length === 3)
        return {
          versions: all(
            `SELECT v.version,u.name AS author,v.updated
        FROM versions v JOIN users u ON u.id=v.author_id WHERE v.project_id=? ORDER BY v.version DESC`,
            id,
          ),
        }
      if (parts.length === 4) {
        if (!/^[1-9]\d*$/.test(item) || !Number.isSafeInteger(Number(item))) fail(400, '版本编号无效。')
        const version = get(
          'SELECT html,name FROM versions WHERE project_id=? AND version=?',
          id,
          Number(item),
        )
        if (!version) fail(404, '找不到此版本。')
        return version
      }
    }
    if (section === 'members' && parts.length === 3 && method === 'GET') {
      const role = permitted()
      const members = all(
        `SELECT u.id,u.name,m.role FROM members m JOIN users u ON u.id=m.user_id
        WHERE m.project_id=? ORDER BY m.role='owner' DESC,u.name`,
        id,
      )
      const invites =
        role === 'owner'
          ? all(
              'SELECT id,role,expires FROM invites WHERE project_id=? AND expires>? ORDER BY expires DESC',
              id,
              Date.now(),
            )
          : []
      return { members, invites }
    }
    if (!['invites', 'members'].includes(section)) return
    const result = writeTransaction(db, () => {
      permitted('owner')
      if (section === 'invites') {
        if (parts.length === 3 && method === 'POST') {
          const role = collaborator(body?.role)
          const value = token()
          const inviteId = randomUUID()
          const expires = Date.now() + day
          run('DELETE FROM invites WHERE expires<=?', Date.now())
          run(
            'INSERT INTO invites (id,project_id,digest,role,expires) VALUES (?,?,?,?,?)',
            inviteId,
            id,
            fingerprint(value),
            role,
            expires,
          )
          return { token: value, id: inviteId, expires }
        }
        if (parts.length === 4 && method === 'DELETE') {
          if (!run('DELETE FROM invites WHERE project_id=? AND id=?', id, item).changes)
            fail(404, '找不到此邀请。')
          return { ok: true }
        }
      }
      if (section === 'members' && parts.length === 4 && ['DELETE', 'PATCH'].includes(method)) {
        if (uid === item) fail(403, '项目所有者不能降级或移除自己。')
        if (!member(id, item)) fail(404, '找不到此成员。')
        if (method === 'DELETE') run('DELETE FROM members WHERE project_id=? AND user_id=?', id, item)
        else
          run(
            'UPDATE members SET role=? WHERE project_id=? AND user_id=?',
            collaborator(body?.role),
            id,
            item,
          )
        return { ok: true }
      }
    })
    if (result) broadcast(id, { type: 'members' })
    return result
  }
  return { route, user, member }
}
