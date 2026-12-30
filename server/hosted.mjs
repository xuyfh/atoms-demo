import { hostedData } from './hosted-data.mjs'
import { hostedDomains } from './hosted-domains.mjs'
import { hostedLive } from './hosted-live.mjs'
import { snapshot, fail, responseBudget } from './live-merge.mjs'

async function hash(input) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
}
// Only the Sites dispatch boundary supplies these headers. This entrypoint
// must never be mounted as a regular Node server accepting client headers.
async function identity(headers) {
  const raw = headers.get('oai-authenticated-user-id')
  if (!raw || !headers.get('oai-authenticated-user-email')) return null
  const id = await hash(raw)
  let display = headers.get('oai-authenticated-user-full-name') || ''
  if (headers.get('oai-authenticated-user-full-name-encoding') === 'percent-encoded-utf-8') {
    try {
      display = decodeURIComponent(display)
    } catch {
      display = ''
    }
  }
  return { id, name: display.trim().slice(0, 48) || '成员 ' + id.slice(0, 6) }
}
function inviteRole(role) {
  if (role !== 'editor' && role !== 'viewer') fail(400, '请选择编辑者或查看者。')
  return role
}
async function readJson(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || ''))
    fail(415, '需要 JSON 请求。')
  const reader = request.body?.getReader()
  if (!reader) fail(400, '缺少请求内容。')
  let length = 0
  const decoder = new TextDecoder('utf8', { fatal: true })
  let raw = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > responseBudget) {
        await reader.cancel()
        fail(413, '请求过大。')
      }
      raw += decoder.decode(value, { stream: true })
    }
    const body = JSON.parse(raw + decoder.decode())
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error()
    return body
  } catch (e) {
    if (e.status) throw e
    fail(400, '无效的 JSON 请求。')
  }
}
async function api(request, env) {
  const { origin, pathname } = new URL(request.url)
  const { method } = request
  const db = env.DB,
    bucket = env.BUCKET
  const parts = pathname.slice('/api/cloud/'.length).split('/')
  const [category, id, section, item] = parts
  const path = parts.length
  const get = method === 'GET',
    post = method === 'POST'
  const sql = (query, ...args) => db.prepare(query).bind(...args)
  const all = async (...args) => (await sql(...args).all()).results
  const file = async (row) => {
    if (!row) fail(404, '未找到已发布的版本。')
    const object = await bucket.get(row.object_key)
    if (!object) fail(503, '暂时无法读取版本文件。')
    return {
      name: row.name,
      html: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await object.arrayBuffer()),
    }
  }
  if (path === 2 && category === 'live' && get)
    return file(
      await sql(
        'SELECT v.name,v.object_key FROM versions v JOIN projects p ON p.id=v.project_id AND v.version=p.published_version WHERE p.id=?',
        id,
      ).first(),
    )
  if (!get && request.headers.get('origin') !== origin) fail(403, '请从同一站点发起请求。')
  const user = await identity(request.headers)
  if (path === 1 && category === 'session' && get) return { user, transport: 'pulse', identity: 'chatgpt' }
  if (!user) fail(401, '请先登录 ChatGPT。')
  const uid = user.id,
    now = Date.now()
  const remember = () =>
    sql(
      'INSERT INTO users(id,name) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name',
      uid,
      user.name,
    )
  const body = get ? {} : await readJson(request)
  const details =
    'SELECT p.id,p.name,p.version,p.updated,m.role FROM projects p JOIN members m ON p.id=m.project_id WHERE m.user_id=?'
  const project = async (pid) => {
    const row = await sql(details + ' AND p.id=?', uid, pid).first()
    if (!row) fail(403, '没有此项目的访问权限。')
    return { project: row }
  }
  if (category === 'join' && path === 1 && post) {
    if (typeof body.token !== 'string' || !/^[\w-]{43}$/.test(body.token)) fail(400, '无效邀请。')
    const digest = await hash(body.token)
    const inv = await sql('SELECT project_id FROM invites WHERE digest=? AND expires>?', digest, now).first()
    if (!inv) fail(410, '邀请已过期、已撤销或已被使用。')
    const pid = inv.project_id
    if (await sql('SELECT 1 FROM members WHERE project_id=? AND user_id=?', pid, uid).first())
      fail(409, '你已是该项目的成员。')
    // The one-use claim and insertion execute in the same transaction.
    const [, added] = await db.batch([
      remember(),
      sql(
        'INSERT OR IGNORE INTO members(project_id,user_id,role) SELECT project_id,?,role FROM invites WHERE digest=? AND expires>?',
        uid,
        digest,
        now,
      ),
      sql('DELETE FROM invites WHERE digest=? AND changes()=1', digest),
      sql('UPDATE projects SET member_epoch=member_epoch+1 WHERE id=? AND changes()=1', pid),
    ])
    if (!added.meta.changes) fail(410, '邀请已失效。')
    return project(pid)
  }
  if (category !== 'projects') fail(404, '找不到接口。')
  if (path === 1 && get) return { projects: await all(details + ' ORDER BY p.updated DESC', uid) }
  if (path === 1 && post) {
    const { html, name } = snapshot(body)
    const pid = crypto.randomUUID(),
      key = 'versions/' + pid + '/' + crypto.randomUUID()
    await bucket.put(key, new TextEncoder().encode(html))
    await db.batch([
      remember(),
      sql('INSERT INTO projects(id,version,name,draft_key,updated) VALUES(?,1,?,?,?)', pid, name, key, now),
      sql("INSERT INTO members(project_id,user_id,role) VALUES(?,?,'owner')", pid, uid),
      sql(
        'INSERT INTO versions(project_id,version,name,object_key,author_id,updated) VALUES(?,1,?,?,?,?)',
        pid,
        name,
        key,
        uid,
        now,
      ),
    ])
    return project(pid)
  }
  if (!id) fail(404, '未找到项目。')
  const membership = await sql(
    'SELECT role,seen FROM members WHERE project_id=? AND user_id=?',
    id,
    uid,
  ).first()
  if (!membership) fail(403, '你已无权访问该项目。')
  const role = membership.role
  const ctx = { db, bucket, origin, user, role, body, parts, method }
  if (path === 2 && get) return project(id)
  if (section === 'data') return hostedData(ctx)
  if (section === 'domains') return hostedDomains(ctx)
  if (section === 'live') return hostedLive(ctx)
  if (section === 'pulse' && path === 3 && post) {
    if (now - membership.seen > 9000)
      await sql('UPDATE members SET seen=? WHERE project_id=? AND user_id=?', now, id, uid).run()
    const state = await sql(
      'SELECT clock,version,member_epoch AS members,data_epoch AS data,domain_epoch AS domains FROM projects WHERE id=?',
      id,
    ).first()
    const online = await all(
      'SELECT user_id FROM members WHERE project_id=? AND seen>? ORDER BY user_id',
      id,
      now - 23000,
    )
    return { ...state, userId: uid, role, online: online.map((s) => s.user_id) }
  }
  if (section === 'versions' && get) {
    if (path === 3)
      return {
        versions: await all(
          'SELECT v.version,v.updated,u.name AS author FROM versions v JOIN users u ON u.id=v.author_id WHERE project_id=? ORDER BY v.version DESC',
          id,
        ),
      }
    if (path === 4 && /^[1-9]\d*$/.test(item) && Number.isSafeInteger(Number(item)))
      return file(
        await sql(
          'SELECT name,object_key FROM versions WHERE project_id=? AND version=?',
          id,
          Number(item),
        ).first(),
      )
  }
  if (section === 'members' && path === 3 && get) {
    const members = await all(
      "SELECT u.name,u.id,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.project_id=? ORDER BY m.role='owner' DESC,u.name",
      id,
    )
    const invites =
      role === 'owner'
        ? await all('SELECT id,role,expires FROM invites WHERE project_id=? AND expires>?', id, now)
        : []
    return { members, invites }
  }
  if (role !== 'owner') fail(403, '仅项目所有者可管理成员。')
  const change = async (statement) => {
    const [result] = await db.batch([
      statement,
      sql('UPDATE projects SET member_epoch=member_epoch+1 WHERE id=? AND changes()=1', id),
    ])
    if (!result.meta.changes) fail(404, '成员或邀请已不存在。')
    return { ok: true }
  }
  if (section === 'invites') {
    if (post && path === 3) {
      const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .slice(0, 43)
      const code = crypto.randomUUID(),
        expires = now + 86400000
      await change(
        sql(
          'INSERT INTO invites(id,project_id,role,digest,expires) VALUES(?,?,?,?,?)',
          code,
          id,
          inviteRole(body.role),
          await hash(token),
          expires,
        ),
      )
      return { id: code, token, expires }
    }
    if (method === 'DELETE' && path === 4)
      return change(sql('DELETE FROM invites WHERE project_id=? AND id=?', id, item))
  }
  if (section === 'members' && path === 4) {
    if (item === uid) fail(403, '不能修改项目所有者。')
    if (method === 'DELETE')
      return change(sql("DELETE FROM members WHERE project_id=? AND user_id=? AND role!='owner'", id, item))
    if (method === 'PATCH')
      return change(
        sql(
          "UPDATE members SET role=? WHERE project_id=? AND user_id=? AND role!='owner'",
          inviteRole(body.role),
          id,
          item,
        ),
      )
  }
  fail(404, '找不到接口。')
}
export async function hostedApi(request, env) {
  const reply = (body, status = 200) =>
    Response.json(body, {
      status,
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
      },
    })
  try {
    const result = await api(request, env)
    return result === undefined ? reply({ error: '接口不存在。' }, 404) : reply(result)
  } catch (e) {
    if (e.status >= 400 && e.status < 600) return reply({ error: e.message }, e.status)
    return reply({ error: '云服务暂时无法完成请求。' }, 500)
  }
}
