import { isDeskBrief } from '../src/desk-brief.mjs'
import { reserveGuest } from './guest-quota.mjs'
import { pageIssue } from './html.mjs'

const day = 86400000
const duration = 260000
const heartbeat = 45000
const quota = { daily: 24, perVisitor: 6, concurrency: 2 }
const cookieName = '__Host-forma-desk'
const ownerActions = new Set(['invite', 'revoke', 'pause', 'poll', 'progress', 'finish'])
const jobActions = new Set(['progress', 'finish', 'read', 'ack', 'cancel'])
const maxHtml = 65536
const wireLimit = 6 * (maxHtml + 4000) + 1024
const utf8 = new TextEncoder()
const active = "phase IN ('queued','reading','writing','checking')"
const claimed = "phase IN ('reading','writing','checking')"
const validId = (v) => typeof v === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)
const validPage = (v) =>
  typeof v === 'string' && v.isWellFormed() && !v.includes('\0') && utf8.encode(v).length <= maxHtml

class DeskError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
function fail(status, message) {
  throw new DeskError(status, message)
}
function reply(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: {
      ...headers,
      'Cache-Control': 'private, no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
async function hash(text) {
  const digest = await crypto.subtle.digest('SHA-256', utf8.encode(text))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
}
async function verifyOwner(secret, auth, action, text) {
  const fields = /^([1-9]\d{12})\.([0-9a-f]{64})$/.exec(auth)
  if (!fields || Math.abs(Date.now() - Number(fields[1])) > 30000) return false
  const key = await crypto.subtle.importKey(
    'raw',
    utf8.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const signature = Uint8Array.from(fields[2].match(/../g), (pair) => parseInt(pair, 16))
  return crypto.subtle.verify('HMAC', key, signature, utf8.encode(fields[1] + '\n' + action + '\n' + text))
}
async function input(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || ''))
    fail(415, '请使用 JSON 提交。')
  const reader = request.body?.getReader()
  if (!reader) fail(400, '需要请求内容。')
  try {
    let size = 0,
      text = ''
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > wireLimit) {
        void reader.cancel().catch(() => {})
        fail(413, '请求过大。')
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
    const data = JSON.parse(text)
    if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, '需要 JSON 对象。')
    return { body: data, text }
  } catch (e) {
    if (e instanceof DeskError) throw e
    fail(400, '请求格式有误。')
  } finally {
    reader.releaseLock()
  }
}

async function handle(request, env) {
  const { origin, pathname } = new URL(request.url)
  const action = pathname.match(/^\/api\/desk\/([a-z]+)$/)?.[1]
  if (!action) fail(404, '没有该操作。')
  if (request.method !== 'POST') fail(405, '只接受 POST。')
  const site = request.headers.get('sec-fetch-site')
  if (request.headers.get('origin') !== origin || (site && site !== 'same-origin'))
    fail(403, '仅支持本站请求。')
  const db = env.DB,
    secret = env.FORMA_DESK_SECRET
  if (!db || typeof secret !== 'string' || secret.trim().length < 32) {
    if (action === 'status') return reply({ active: false, online: false })
    fail(503, '演示任务通道尚未启用。')
  }
  const owner = await hash('desk:' + secret)
  const auth = request.headers.get('x-forma-desk')
  if (ownerActions.has(action) && !auth) fail(403, '没有管理权限。')
  const { body, text } = await input(request)
  if (ownerActions.has(action) && !(await verifyOwner(secret, auth, action, text)))
    fail(403, '没有管理权限。')
  const { id } = body
  if (jobActions.has(action) && !validId(id)) fail(400, '任务编号无效。')
  const now = Date.now()
  const sql = (text, ...args) => (args.length ? db.prepare(text).bind(...args) : db.prepare(text))
  const online = () => sql('SELECT 1 FROM desk_heartbeat WHERE owner=? AND seen>?', owner, now - heartbeat)
  const mark = () =>
    sql(
      'INSERT INTO desk_heartbeat(owner,seen) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET seen=excluded.seen WHERE seen<?',
      owner,
      now,
      now - 8000,
    )
  const release = (condition) =>
    'UPDATE guest_generations SET active_until=0 WHERE active_until>0 AND id IN (SELECT id FROM desk_jobs WHERE ' +
    condition +
    ')'
  // Jobs share the identifier of their quota lease. Retire the lease before
  // deleting its job, including when an invitation expires or is revoked.
  function cleanup() {
    return [
      sql(release('expires<=? OR session_id IN (SELECT id FROM desk_sessions WHERE expires<=?)'), now, now),
      sql('DELETE FROM desk_sessions WHERE expires<=?', now),
      sql('DELETE FROM desk_jobs WHERE expires<=?', now),
    ]
  }
  const owned = 'session_id IN (SELECT id FROM desk_sessions WHERE owner=? AND expires>?)'
  if (action === 'invite') {
    const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .slice(0, 43)
    const expiresAt = now + 7 * day
    await db.batch([
      ...cleanup(),
      sql(
        'INSERT INTO desk_sessions(owner,invite,expires) VALUES(?,?,?)',
        owner,
        await hash(token),
        expiresAt,
      ),
    ])
    return reply({ token, expiresAt })
  }
  if (action === 'pause') {
    await sql('DELETE FROM desk_heartbeat WHERE owner=?', owner).run()
    return reply({ ok: true })
  }
  if (action === 'revoke') {
    await db.batch([
      sql(release('session_id IN (SELECT id FROM desk_sessions WHERE owner=?)'), owner),
      sql('DELETE FROM desk_sessions WHERE owner=?', owner),
      sql('DELETE FROM desk_heartbeat WHERE owner=?', owner),
    ])
    return reply({ ok: true })
  }
  if (action === 'poll') {
    // D1 runs the claim and plaintext removal together. The SELECT used by
    // UPDATE chooses one FIFO job, even when two owner tabs poll concurrently.
    const batch = await db.batch([
      ...cleanup(),
      mark(),
      sql(
        `UPDATE desk_jobs SET phase='reading' WHERE id=(
        SELECT id FROM desk_jobs WHERE phase='queued' AND ` +
          owned +
          `
        ORDER BY created,rowid LIMIT 1) RETURNING id,prompt,previous,variant`,
        owner,
        now,
      ),
      sql(
        "UPDATE desk_jobs SET prompt=NULL,previous=NULL WHERE phase='reading' AND prompt IS NOT NULL AND " +
          owned,
        owner,
        now,
      ),
      sql(
        `SELECT count(*) AS invited, count(browser) AS bound,
        (SELECT count(*) FROM desk_jobs WHERE phase='queued' AND ` +
          owned +
          `) AS queued,
        max(0,?-(SELECT count(*) FROM guest_generations WHERE started>=?)) AS remaining
        FROM desk_sessions WHERE owner=?`,
        owner,
        now,
        quota.daily,
        Math.floor(now / day) * day,
        owner,
      ),
    ])
    return reply({ job: batch.at(-3).results[0] ?? null, stats: batch.at(-1).results[0] })
  }
  const assigned = 'id=? AND expires>? AND ' + claimed + ' AND ' + owned
  if (action === 'progress') {
    if (!['reading', 'writing', 'checking'].includes(body.phase)) fail(400, '任务阶段无效。')
    const [, state] = await db.batch([
      // A progress update in flight cannot resume a paused host. Only polling may do so.
      sql('UPDATE desk_heartbeat SET seen=? WHERE owner=? AND seen<?', now, owner, now - 8000),
      sql(
        'UPDATE desk_jobs SET phase=? WHERE ' + assigned + ' RETURNING id',
        body.phase,
        id,
        now,
        owner,
        now,
      ),
    ])
    return reply({ cancelled: !state.results.length })
  }
  if (action === 'finish') {
    const failed = body.error === 'failed'
    if (
      failed
        ? body.html !== undefined
        : body.error !== undefined || !validPage(body.html) || pageIssue(body.html)
    )
      fail(400, '请提供完整且有效的网页或失败标记。')
    const statements = [
      sql(
        'UPDATE desk_jobs SET phase=?,html=?,expires=? WHERE ' + assigned + ' RETURNING id',
        failed ? 'failed' : 'done',
        failed ? null : body.html,
        now + 120000,
        id,
        now,
        owner,
        now,
      ),
    ]
    if (!failed)
      statements.push(
        sql(
          `INSERT OR IGNORE INTO desk_outputs(session_id,digest)
      SELECT session_id,? FROM desk_jobs WHERE id=? AND phase='done' AND html=? AND ` + owned,
          await hash(body.html),
          id,
          body.html,
          owner,
          now,
        ),
      )
    statements.push(sql(release('id=? AND ' + owned + ' AND NOT (' + active + ')'), id, owner, now))
    const [finished] = await db.batch(statements)
    return reply({ ok: !!finished.results.length, cancelled: !finished.results.length })
  }
  if (action === 'redeem') {
    if (typeof body.token !== 'string' || !/^[\w-]{43}$/.test(body.token)) fail(400, '邀请无效。')
    const token = crypto.randomUUID()
    const [bound, host] = await db.batch([
      sql(
        'UPDATE desk_sessions SET browser=?,invite=NULL WHERE owner=? AND invite=? AND expires>? RETURNING expires',
        await hash(token),
        owner,
        await hash(body.token),
        now,
      ),
      online(),
    ])
    const session = bound.results[0]
    if (!session) fail(410, '邀请已失效、已被使用或已撤销。')
    const cookie =
      cookieName +
      '=' +
      token +
      '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' +
      Math.ceil((session.expires - now) / 1000)
    return reply({ active: true, online: !!host.results.length, expiresAt: session.expires }, 200, {
      'Set-Cookie': cookie,
    })
  }
  const raw = request.headers
    .get('cookie')
    ?.split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith(cookieName + '='))
    ?.slice(cookieName.length + 1)
  const session = validId(raw)
    ? await sql(
        'SELECT id,expires FROM desk_sessions WHERE owner=? AND browser=? AND expires>?',
        owner,
        await hash(raw),
        now,
      ).first()
    : null
  if (action === 'status') {
    if (!session) return reply({ active: false, online: false })
    return reply({ active: true, online: !!(await online().first()), expiresAt: session.expires })
  }
  if (!session) fail(403, '请先使用有效的演示邀请。')
  const sid = session.id
  if (action === 'submit') {
    const { prompt, previous = '', variant } = body
    if (
      Object.keys(body).some((k) => !['prompt', 'previous', 'variant'].includes(k)) ||
      typeof prompt !== 'string' ||
      !prompt.trim() ||
      !prompt.isWellFormed() ||
      prompt.length > 4000 ||
      !['A', 'B'].includes(variant)
    )
      fail(400, '请提交 1 到 4000 字的网页需求和方案编号。')
    if (!validPage(previous)) fail(413, '上一版网页最多 64 KiB。')
    if (!isDeskBrief(prompt, !!previous)) fail(400, '请选择支持的演示需求。')
    if (
      previous &&
      !(await sql(
        'SELECT 1 FROM desk_outputs WHERE session_id=? AND digest=?',
        sid,
        await hash(previous),
      ).first())
    )
      fail(409, '只能继续修改本次演示生成的原始网页。')
    if (!(await online().first())) fail(503, '演示主机暂时离线，请稍后重试。')
    // A separate, visitor-controlled quota cookie must not reset this invitation's allowance.
    const headers = new Headers({ cookie: '__Host-forma-guest=' + raw })
    const ip = request.headers.get('cf-connecting-ip')
    if (ip) headers.set('cf-connecting-ip', ip)
    const lease = await reserveGuest(new Request(request.url, { headers }), env, { ...quota, now })
    try {
      const submitted = await sql(
        `INSERT INTO desk_jobs(id,session_id,phase,created,expires,prompt,previous,variant)
        SELECT ?,id,'queued',?,?,?,?,? FROM desk_sessions WHERE id=? AND owner=? AND expires>?`,
        lease.id,
        now,
        now + duration,
        prompt.trim(),
        previous,
        variant,
        sid,
        owner,
        now,
      ).run()
      if (!submitted.meta.changes) fail(403, '本次演示已结束。')
    } catch (e) {
      await lease.release()
      throw e
    }
    return reply({ id: lease.id, remaining: lease.remaining }, 200, lease.headers)
  }
  if (action === 'read') {
    const job = await sql(
      'SELECT phase,html FROM desk_jobs WHERE id=? AND session_id=? AND expires>?',
      id,
      sid,
      now,
    ).first()
    if (!job) {
      // Also retire expired input if the owner went offline during a job.
      await db.batch(cleanup())
      fail(404, '任务已过期或不存在。')
    }
    return reply(job.phase === 'done' ? job : { phase: job.phase })
  }
  if (action === 'cancel') {
    await db.batch([
      sql(
        "UPDATE desk_jobs SET phase='cancelled',prompt=NULL,previous=NULL,html=NULL WHERE id=? AND session_id=? AND " +
          active,
        id,
        sid,
      ),
      sql(release("id=? AND session_id=? AND phase='cancelled'"), id, sid),
    ])
    return reply({ ok: true })
  }
  if (action === 'ack') {
    await sql('DELETE FROM desk_jobs WHERE id=? AND session_id=? AND NOT (' + active + ')', id, sid).run()
    return reply({ ok: true })
  }
  fail(404, '没有该操作。')
}

export async function deskApi(request, env) {
  try {
    return await handle(request, env)
  } catch (e) {
    if (e instanceof DeskError || e?.status === 429) return reply({ error: e.message }, e.status, e.headers)
    return reply({ error: '演示任务暂时不可用，请稍后重试。' }, 503)
  }
}
