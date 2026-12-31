import { isDeskBrief } from '../src/desk-brief.mjs'
import { guestRemaining, reserveGuest } from './guest-quota.mjs'
import { TEAM_JOB_MS, PART_BYTES, MAX_DESK_PROMPT, validDeskPrompt } from '../src/desk-protocol.mjs'
import { MAX_HTML, pageIssue } from './html.mjs'
import { appRequest, prepareRelease } from './app-service.mjs'

const day = 86400000
const duration = 260000
const heartbeat = 45000
const quota = { daily: 24, perVisitor: 6, concurrency: 2 }
const cookieName = '__Host-forma-desk'
const ownerActions = new Set(['invite', 'revoke', 'pause', 'poll', 'put', 'progress', 'finish'])
const jobActions = new Set(['progress', 'put', 'finish', 'part', 'read', 'ack', 'cancel'])
const maxSteps = 750 * 1024
const maxParts = Math.ceil(MAX_HTML / PART_BYTES)
const validDigest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const validIndex = (value) => Number.isInteger(value) && value >= 0 && value < maxParts
const maxHtml = 65536
const wireLimit = 6 * (maxHtml + MAX_DESK_PROMPT) + 1024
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
function deskKey(secret) {
  return crypto.subtle.importKey('raw', utf8.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}
const signatureBytes = (hex) => Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16))
async function verifyOwner(secret, auth, action, text) {
  const fields = /^([1-9]\d{12})\.([0-9a-f]{64})$/.exec(auth)
  if (!fields || Math.abs(Date.now() - Number(fields[1])) > 30000) return false
  const message = utf8.encode(fields[1] + '\n' + action + '\n' + text)
  return crypto.subtle.verify('HMAC', await deskKey(secret), signatureBytes(fields[2]), message)
}
function deskCookie(value, until, now) {
  return (
    cookieName +
    '=' +
    value +
    '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' +
    Math.ceil((until - now) / 1000)
  )
}

// An explicit, fixed window is required. Reloading the page, clearing storage
// or redeploying the Worker cannot start a new trial. Status is read-only in D1.
async function publicAccess(secret, start, now, raw, issue) {
  const expires = start + 7 * day
  if (!Number.isSafeInteger(start) || start <= 0 || !Number.isSafeInteger(expires) || now < start)
    return { reason: 'paused' }
  if (now >= expires) return { reason: 'expired' }
  const key = await deskKey(secret)
  const message = (id) => utf8.encode('forma-public-v1:' + expires + ':' + id)
  const [id, mac, extra] = (raw ?? '').split('.')
  if (
    extra === undefined &&
    validId(id) &&
    validDigest(mac) &&
    (await crypto.subtle.verify('HMAC', key, signatureBytes(mac), message(id)))
  )
    return { token: id, expires }
  if (!issue) return { reason: 'missing' }
  const token = crypto.randomUUID()
  const signed = await crypto.subtle.sign('HMAC', key, message(token))
  const hex = Array.from(new Uint8Array(signed), (b) => b.toString(16).padStart(2, '0')).join('')
  return { token, expires, cookie: deskCookie(token + '.' + hex, expires, now) }
}

function quotaFor(request, token, trial, retry, now) {
  // Ignore any separate guest cookie. The original, already-issued acceptance
  // session is the only exception to network accounting. It still spends global uses.
  const headers = new Headers({ cookie: '__Host-forma-guest=' + token })
  const ip = request.headers.get('cf-connecting-ip')
  if (ip && !trial) headers.set('cf-connecting-ip', ip)
  return {
    request: new Request(request.url, { headers }),
    limits: { ...quota, now, perVisitor: trial ? 2 + retry : quota.perVisitor },
  }
}
function stepsJSON(steps) {
  if (steps === undefined) return null
  if (!Array.isArray(steps)) fail(400, '执行记录无效。')
  const raw = JSON.stringify(steps)
  if (utf8.encode(raw).length > maxSteps) fail(413, '执行记录过大。')
  return raw
}
function decodePart(part) {
  if (
    typeof part !== 'string' ||
    !part.length ||
    part.length > 4 * Math.ceil(PART_BYTES / 3) ||
    part.length % 4
  )
    fail(400, '分片格式有误。')
  let data
  try {
    data = atob(part)
  } catch {
    fail(400, '分片格式有误。')
  }
  if (btoa(data) !== part) fail(400, '分片编码无效。')
  return data
}
const asBase64 = (hex) => btoa(String.fromCharCode(...hex.match(/../g).map((s) => parseInt(s, 16))))

// Bounded D1 reads avoid both the single-row limit and a response holding
// the entire base64 representation alongside the decoded page. Parts cannot
// be overwritten. A concurrent cancellation prevents the final state change.
async function verifyParts(sql, id, parts, digest) {
  const bytes = new Uint8Array(Math.min(parts * PART_BYTES, MAX_HTML))
  let offset = 0
  for (let first = 0; first < parts; first += 3) {
    const end = Math.min(first + 3, parts)
    const { results } = await sql(
      'SELECT idx,data FROM desk_parts WHERE job=? AND idx>=? AND idx<? ORDER BY idx',
      id,
      first,
      end,
    ).all()
    if (results.length !== end - first) fail(409, '作品分片不完整。')
    for (const { idx, data } of results) {
      const binary = decodePart(data)
      if ((idx !== parts - 1 && binary.length !== PART_BYTES) || offset + binary.length > MAX_HTML)
        fail(400, '作品分片大小不匹配。')
      for (let i = 0; i < binary.length; i++) bytes[offset++] = binary.charCodeAt(i)
    }
  }
  const payload = bytes.subarray(0, offset)
  if (
    btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', payload)))) !==
    asBase64(digest)
  )
    fail(400, '作品校验未通过。')
  let html
  try {
    html = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(payload)
  } catch {
    fail(400, '作品文本编码有误。')
  }
  if (html.includes('\0') || pageIssue(html)) fail(400, '网页验证未通过。')
  return html
}
async function input(request, limit) {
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
      if (size > limit) {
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
  const ticket = pathname.match(/^\/api\/apps\/([0-9a-f-]{36})$/)?.[1]
  if (!action && !ticket) fail(404, '没有该操作。')
  if (request.method !== 'POST') fail(405, '只接受 POST。')
  const site = request.headers.get('sec-fetch-site')
  if (request.headers.get('origin') !== origin || (site && site !== 'same-origin'))
    fail(403, '仅支持本站请求。')
  if (ticket) {
    const { body } = await input(request, 16 * 1024)
    return reply(await appRequest(ticket, body, request, env, fail))
  }
  const db = env.DB,
    secret = env.FORMA_DESK_SECRET
  if (!db || typeof secret !== 'string' || secret.trim().length < 32) {
    if (action === 'status') return reply({ active: false, online: false })
    fail(503, '演示任务通道尚未启用。')
  }
  const owner = await hash('desk:' + secret)
  const auth = request.headers.get('x-forma-desk')
  if (ownerActions.has(action) && !auth) fail(403, '没有管理权限。')
  const { body, text } = await input(
    request,
    auth && ['progress', 'put', 'finish'].includes(action) ? maxSteps + 2048 : wireLimit,
  )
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
    const trial = body.trial === true
    const expiresAt = trial ? (Math.floor(now / day) + 1) * day : now + 7 * day
    const invite = await hash(token)
    // This one-time authorization survives revocation and expiry. The issue
    // identifier is independent of the invitation and cannot be redeemed.
    const issueId = crypto.randomUUID()
    const invitations = trial
      ? [
          sql('INSERT OR IGNORE INTO desk_trials(owner,issue_id) VALUES(?,?)', owner, issueId),
          sql(
            'INSERT INTO desk_sessions(owner,invite,expires,trial) SELECT owner,?,?,1 FROM desk_trials WHERE owner=? AND issue_id=?',
            invite,
            expiresAt,
            owner,
            issueId,
          ),
        ]
      : [sql('INSERT INTO desk_sessions(owner,invite,expires) VALUES(?,?,?)', owner, invite, expiresAt)]
    const batch = await db.batch([...cleanup(), ...invitations])
    if (!batch.at(-1).meta.changes) fail(409, '本次验收邀请已签发。')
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
        ORDER BY created,rowid LIMIT 1) RETURNING id,prompt,previous,variant,team,recipient`,
        owner,
        now,
      ),
      sql(
        "UPDATE desk_jobs SET prompt=NULL,previous=CASE WHEN team=1 THEN previous END WHERE phase='reading' AND prompt IS NOT NULL AND " +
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
    const row = batch.at(-3).results[0]
    const job = row
      ? {
          id: row.id,
          prompt: row.prompt,
          variant: row.variant,
          ...(row.team
            ? { team: true, recipient: row.recipient ?? undefined, previousDigest: row.previous ?? undefined }
            : { previous: row.previous }),
        }
      : null
    return reply({ job, stats: batch.at(-1).results[0] })
  }
  const assigned = 'id=? AND expires>? AND ' + claimed + ' AND ' + owned
  if (action === 'put') {
    const { index, part } = body
    if (!validIndex(index)) fail(400, '分片编号无效。')
    const raw = decodePart(part)
    if (index * PART_BYTES + raw.length > MAX_HTML) fail(413, '作品过大。')
    const [, stored] = await db.batch([
      sql('UPDATE desk_heartbeat SET seen=? WHERE owner=? AND seen<?', now, owner, now - 8000),
      sql(
        'INSERT INTO desk_parts(job,idx,data) SELECT id,?,? FROM desk_jobs WHERE team=1 AND ' +
          assigned +
          ' ON CONFLICT(job,idx) DO UPDATE SET data=excluded.data WHERE data=excluded.data RETURNING idx',
        index,
        part,
        id,
        now,
        owner,
        now,
      ),
    ])
    return reply({ ok: !!stored.results.length, cancelled: !stored.results.length })
  }
  if (action === 'progress') {
    if (!['reading', 'writing', 'checking'].includes(body.phase)) fail(400, '任务阶段无效。')
    const [, state] = await db.batch([
      // A progress update in flight cannot resume a paused host. Only polling may do so.
      sql('UPDATE desk_heartbeat SET seen=? WHERE owner=? AND seen<?', now, owner, now - 8000),
      sql(
        'UPDATE desk_jobs SET phase=?,steps=coalesce(?,steps) WHERE ' + assigned + ' RETURNING id',
        body.phase,
        stepsJSON(body.steps),
        id,
        now,
        owner,
        now,
      ),
    ])
    return reply({ cancelled: !state.results.length })
  }
  if (action === 'finish') {
    const { html, parts, digest } = body
    const failed = body.error === 'failed'
    const chunked = parts !== undefined || digest !== undefined
    let cloudRelease
    const steps = stepsJSON(body.steps)
    if (failed ? html !== undefined || chunked : body.error !== undefined) fail(400, '交付状态无效。')
    if (chunked) {
      if (
        html !== undefined ||
        !Number.isInteger(parts) ||
        parts < 1 ||
        parts > maxParts ||
        !validDigest(digest)
      )
        fail(400, '作品信息无效。')
      if (!(await sql('SELECT 1 FROM desk_jobs WHERE team=1 AND ' + assigned, id, now, owner, now).first()))
        return reply({ ok: false, cancelled: true })
      const page = await verifyParts(sql, id, parts, digest)
      cloudRelease = await prepareRelease({ sql, env, id, html: page, digest, assigned, owner, now })
    } else if (!failed && (!validPage(html) || pageIssue(html)))
      fail(400, '请提供完整且有效的网页或失败标记。')
    const hashValue = failed ? null : chunked ? asBase64(digest) : await hash(html)
    const end = Date.now()
    const statements = [
      sql(
        'UPDATE desk_jobs SET phase=?,html=?,expires=?,steps=coalesce(?,steps),parts=?,digest=? WHERE ' +
          assigned +
          (failed ? '' : chunked ? ' AND team=1' : ' AND team=0') +
          ' RETURNING id',
        failed ? 'failed' : 'done',
        html ?? null,
        end + (chunked ? 300000 : 120000),
        steps,
        parts ?? null,
        hashValue,
        id,
        end,
        owner,
        end,
      ),
    ]
    if (!failed)
      statements.push(
        sql(
          "INSERT OR IGNORE INTO desk_outputs(session_id,digest) SELECT session_id,digest FROM desk_jobs WHERE id=? AND phase='done' AND digest=? AND " +
            owned,
          id,
          hashValue,
          owner,
          end,
        ),
      )
    else
      statements.push(
        sql(
          "DELETE FROM desk_parts WHERE job IN (SELECT id FROM desk_jobs WHERE id=? AND phase='failed' AND " +
            owned +
            ')',
          id,
          owner,
          end,
        ),
      )
    if (cloudRelease) statements.push(cloudRelease.statement)
    statements.push(sql(release('id=? AND ' + owned + ' AND NOT (' + active + ')'), id, owner, end))
    const [finished] = await db.batch(statements)
    if (cloudRelease && !finished.results.length) await cloudRelease.discard()
    return reply({ ok: !!finished.results.length, cancelled: !finished.results.length })
  }
  if (action === 'redeem') {
    if (typeof body.token !== 'string' || !/^[\w-]{43}$/.test(body.token)) fail(400, '邀请无效。')
    const token = crypto.randomUUID()
    const [bound, host] = await db.batch([
      sql(
        'UPDATE desk_sessions SET browser=?,invite=NULL WHERE owner=? AND invite=? AND expires>? RETURNING expires,trial,trial_retry',
        await hash(token),
        owner,
        await hash(body.token),
        now,
      ),
      online(),
    ])
    const session = bound.results[0]
    if (!session) fail(410, '邀请已失效、已被使用或已撤销。')
    const cookie = deskCookie(token, session.expires, now)
    return reply(
      {
        active: true,
        online: !!host.results.length,
        expiresAt: session.expires,
        team: true,
        ...(session.trial ? { trial: true, trialRetry: !!session.trial_retry } : {}),
      },
      200,
      {
        'Set-Cookie': cookie,
      },
    )
  }
  const raw = request.headers
    .get('cookie')
    ?.split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith(cookieName + '='))
    ?.slice(cookieName.length + 1)
  const invited = validId(raw)
    ? await sql(
        'SELECT id,expires,trial,trial_retry FROM desk_sessions WHERE owner=? AND browser=? AND expires>?',
        owner,
        await hash(raw),
        now,
      ).first()
    : null
  const access = invited
    ? null
    : await publicAccess(secret, Number(env.FORMA_CODEX_START), now, raw, action === 'status')
  if (!invited && !access.token) {
    if (action === 'status') return reply({ active: false, online: false, reason: access.reason })
    fail(403, access.reason === 'expired' ? '公开体验已结束。' : '请刷新页面并允许本站使用 Cookie。')
  }
  const token = invited ? raw : access.token
  const browser = invited ? await hash(token) : 'public:' + (await hash(token))
  const budget = quotaFor(request, token, invited?.trial, invited?.trial_retry, now)
  if (action === 'status') {
    const [host, remaining] = await Promise.all([
      online().first(),
      guestRemaining(budget.request, env, budget.limits),
    ])
    return reply(
      {
        active: true,
        online: !!host,
        expiresAt: invited?.expires ?? access.expires,
        remaining,
        team: true,
        ...(!invited ? { public: true } : {}),
        ...(invited?.trial ? { trial: true, trialRetry: !!invited.trial_retry } : {}),
      },
      200,
      access?.cookie ? { 'Set-Cookie': access.cookie } : {},
    )
  }
  const session =
    invited ??
    (await sql(
      'SELECT id FROM desk_sessions WHERE owner=? AND browser=? AND expires>?',
      owner,
      browser,
      now,
    ).first())
  const sid = session?.id
  if (!session && action !== 'submit') fail(403, '未找到本浏览器的任务。')
  if (action === 'submit') {
    const { prompt, previous = '', variant, recipient, previousDigest } = body
    const team = body.team === true
    if (invited?.trial && !team) fail(403, '验收邀请只可使用团队模式。')
    const fields = team
      ? ['prompt', 'variant', 'team', 'recipient', 'previousDigest']
      : ['prompt', 'previous', 'variant']
    if (recipient !== undefined && !['mike', 'alex', 'emma', 'bob'].includes(recipient))
      fail(400, '团队成员无效。')
    if (previousDigest !== undefined && !validDigest(previousDigest)) fail(400, '旧版摘要无效。')
    if (
      Object.keys(body).some((k) => !fields.includes(k)) ||
      !validDeskPrompt(prompt) ||
      !['A', 'B'].includes(variant)
    )
      fail(400, '请提交 1 到 4000 字的网页需求和方案编号。')
    if (!validPage(previous)) fail(413, '上一版网页最多 64 KiB。')
    if (!team && !isDeskBrief(prompt, !!previous))
      fail(400, '单人模式仅支持预设需求。可切换至远程团队自由描述。')
    if (
      (previous || previousDigest) &&
      (!session ||
        !(await sql(
          'SELECT 1 FROM desk_outputs WHERE session_id=? AND digest=?',
          sid,
          previousDigest ? asBase64(previousDigest) : await hash(previous),
        ).first()))
    )
      fail(409, '只能继续修改本次演示生成的原始网页。')
    if (!(await online().first())) fail(503, '演示主机暂时离线，请稍后重试。')
    const lease = await reserveGuest(budget.request, env, {
      ...budget.limits,
      lease: team ? TEAM_JOB_MS : undefined,
    })
    try {
      // Opening the demo creates no database records. Only a budgeted first
      // submission can materialize the session. Two parallel variants share it.
      const batch = []
      if (!session)
        batch.push(
          sql(
            'INSERT INTO desk_sessions(owner,browser,expires) VALUES(?,?,?) ON CONFLICT(browser) DO NOTHING',
            owner,
            browser,
            access.expires,
          ),
        )
      batch.push(
        sql(
          `INSERT INTO desk_jobs(id,session_id,phase,created,expires,prompt,previous,variant,team,recipient)
        SELECT ?,id,'queued',?,?,?,?,?,?,? FROM desk_sessions WHERE browser=? AND owner=? AND expires>?`,
          lease.id,
          now,
          now + (team ? TEAM_JOB_MS : duration),
          prompt.trim(),
          team ? (previousDigest ?? null) : previous,
          variant,
          Number(team),
          recipient ?? null,
          browser,
          owner,
          now,
        ),
      )
      const submitted = (await db.batch(batch)).at(-1)
      if (!submitted.meta.changes) fail(403, '本次演示已结束。')
    } catch (e) {
      await lease.release()
      throw e
    }
    return reply({ id: lease.id, remaining: lease.remaining }, 200, lease.headers)
  }
  if (action === 'part') {
    if (!validIndex(body.index)) fail(400, '分片编号无效。')
    const part = await sql(
      "SELECT p.data AS part FROM desk_parts p JOIN desk_jobs j ON j.id=p.job WHERE j.id=? AND j.session_id=? AND j.phase='done' AND j.expires>? AND p.idx=? AND p.idx<j.parts",
      id,
      sid,
      now,
      body.index,
    ).first()
    if (!part) fail(404, '分片不存在。')
    return reply(part)
  }
  if (action === 'read') {
    const job = await sql(
      'SELECT phase,html,steps,parts,digest,(SELECT ticket FROM app_releases WHERE job=desk_jobs.id) backend FROM desk_jobs WHERE id=? AND session_id=? AND expires>?',
      id,
      sid,
      now,
    ).first()
    if (!job) {
      // Also retire expired input if the owner went offline during a job.
      await db.batch(cleanup())
      fail(404, '任务已过期或不存在。')
    }
    const data = { phase: job.phase }
    if (job.steps) data.steps = JSON.parse(job.steps)
    if (job.phase === 'done') {
      if (job.parts) {
        if (job.backend) data.backend = job.backend
        data.parts = job.parts
        data.digest = Array.from(atob(job.digest), (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(
          '',
        )
      } else data.html = job.html
    }
    return reply(data)
  }
  if (action === 'cancel') {
    await db.batch([
      sql(
        "UPDATE desk_jobs SET phase='cancelled',prompt=NULL,previous=NULL,html=NULL,steps=NULL WHERE id=? AND session_id=? AND " +
          active,
        id,
        sid,
      ),
      sql(release("id=? AND session_id=? AND phase='cancelled'"), id, sid),
      sql(
        "DELETE FROM desk_parts WHERE job IN (SELECT id FROM desk_jobs WHERE id=? AND session_id=? AND phase='cancelled')",
        id,
        sid,
      ),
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
