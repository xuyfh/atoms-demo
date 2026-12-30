const day = 86_400_000
const burstWindow = 10_000
const defaultLease = 300_000
const cookieName = '__Host-forma-guest'

function deny(message, wait, exhausted = false) {
  const headers = { 'Retry-After': String(Math.max(1, Math.ceil(wait / 1000))) }
  if (exhausted) headers['X-Forma-Remaining'] = '0'
  throw Object.assign(Error(message), { status: 429, headers })
}

async function digest(value) {
  const data = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return btoa(String.fromCharCode(...new Uint8Array(data)))
}

// Set this same-site cookie on the configuration response, before A/B requests race.
export function guestSession(request) {
  const cookie = (request.headers.get('cookie') || '')
    .split(';')
    .find((s) => s.trim().startsWith(cookieName + '='))
  const raw = cookie?.trim().slice(cookieName.length + 1)
  const existing = raw && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(raw)
  const token = existing ? raw : crypto.randomUUID()
  const setCookie = existing
    ? null
    : cookieName + '=' + token + '; Path=/; Max-Age=86400; HttpOnly; Secure; SameSite=Strict'
  return { token, setCookie }
}

// Admission and the read-only counter must see exactly the same visitor,
// network and UTC day. Only the conditional INSERT below can spend a use.
async function usageQuery(request, now) {
  const today = Math.floor(now / day) * day
  const { token, setCookie } = guestSession(request)
  const visitor = await digest('visitor:' + token)
  // Only the Sites edge may supply the network identifier. Never use X-Forwarded-For.
  // Without a network signal, group new sessions for burst protection only.
  const ip = request.headers.get('cf-connecting-ip')
  const network = ip ? await digest(today + ':' + ip) : setCookie ? '' : null
  const counts = `SELECT
    count(*) FILTER (WHERE started>=?) AS total,
    count(*) FILTER (WHERE started>=? AND (visitor=? OR (network=? AND network<>''))) AS used,
    count(*) FILTER (WHERE started>? AND (visitor=? OR network=?)) AS burst,
    count(*) FILTER (WHERE active_until>?) AS active
    FROM guest_generations`
  const params = [today, today, visitor, network, now - burstWindow, visitor, network, now]
  return { counts, params, today, visitor, network, setCookie }
}

export async function guestRemaining(request, env, { daily, perVisitor, now }) {
  const { counts, params } = await usageQuery(request, now)
  const { total, used } = await env.DB.prepare(counts)
    .bind(...params)
    .first()
  return Math.max(0, Math.min(daily - total, perVisitor - used))
}

// One row per accepted generation, including cancelled or failed attempts.
// An active lease expires even when the worker is interrupted before release.
export async function reserveGuest(
  request,
  env,
  { daily = 24, perVisitor = 6, concurrency = 2, lease = defaultLease, now = Date.now() } = {},
) {
  if (!lease || ![daily, perVisitor, concurrency, lease, now].every((n) => Number.isSafeInteger(n) && n >= 0))
    throw Object.assign(Error('公开生成服务配置无效。'), { status: 503 })
  const { counts, params, today, visitor, network, setCookie } = await usageQuery(request, now)
  const untilTomorrow = today + day - now
  if (!daily || !perVisitor || !concurrency) deny('公开生成已暂停。', untilTomorrow)
  const id = crypto.randomUUID()
  const sql = (query, ...args) => env.DB.prepare(query).bind(...args)
  // D1 executes the entire batch in one transaction. A conditional insert
  // prevents parallel workers from spending the last credit more than once.
  const [, result, usage] = await env.DB.batch([
    sql(
      'DELETE FROM guest_generations WHERE started<? AND active_until<=?',
      Math.min(today, now - burstWindow),
      now,
    ),
    sql(
      `WITH usage AS (${counts})
       INSERT INTO guest_generations(id, visitor, network, started, active_until)
       SELECT ?,?,?,?,? FROM usage WHERE total<? AND used<? AND burst<2 AND active<?`,
      ...params,
      id,
      visitor,
      network,
      now,
      now + lease,
      daily,
      perVisitor,
      concurrency,
    ),
    sql(counts, ...params),
  ])
  const { total, used, burst } = usage.results[0]
  if (!result.meta.changes) {
    if (total >= daily) deny('今天的公开生成额度已用完，请明天再试。', untilTomorrow, true)
    if (used >= perVisitor) deny('你今天的体验次数已用完，请明天再试。', untilTomorrow, true)
    if (burst >= 2) deny('操作太频繁，请稍候再试。', burstWindow)
    deny('有其他作品正在生成，请稍候再试。', 5000)
  }
  const remaining = Math.min(daily - total, perVisitor - used)
  const headers = { 'X-Forma-Remaining': String(remaining) }
  if (setCookie) headers['Set-Cookie'] = setCookie
  return {
    id,
    remaining,
    headers,
    async release() {
      await sql('UPDATE guest_generations SET active_until=0 WHERE id=? AND active_until>0', id).run()
    },
  }
}
