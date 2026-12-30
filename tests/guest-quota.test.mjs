import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { reserveGuest } from '../server/guest-quota.mjs'
import { fakeD1 } from './hosted-harness.mjs'

const noon = Date.UTC(2026, 11, 30, 12)

function setup(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const sql = readFileSync(new URL('../drizzle/0003_guest_quota.sql', import.meta.url), 'utf8')
  db.exec(sql)
  const env = { DB: fakeD1(db) }
  return {
    rows: () => db.prepare('SELECT * FROM guest_generations').all(),
    claim(headers = {}, options = {}) {
      const request = new Request('https://studio.example/api/generate', {
        method: 'POST',
        headers,
        body: '这个提示词不应写入数据库',
      })
      return reserveGuest(request, env, { now: noon, ...options })
    },
  }
}

function denied(reason, retry) {
  return (e) => {
    assert.equal(e.status, 429)
    assert.match(e.message, reason)
    assert.equal(e.headers['Retry-After'], String(retry))
    assert.equal(e.headers['X-Forma-Remaining'], /明天再试/.test(e.message) ? '0' : undefined)
    return true
  }
}

test('a browser without identity or network headers receives a secure cookie and a daily budget', async (t) => {
  const { claim, rows } = setup(t)
  const first = await claim({}, { perVisitor: 2 })
  assert.equal(first.remaining, 1)
  assert.equal(first.headers['X-Forma-Remaining'], '1')
  const session = first.headers['Set-Cookie']
  assert.match(
    session,
    /^__Host-forma-guest=[a-f0-9-]{36}; Path=\/; Max-Age=86400; HttpOnly; Secure; SameSite=Strict$/,
  )
  const cookie = session.split(';')[0]
  await first.release()
  await first.release()
  const second = await claim({ cookie: 'other=value; ' + cookie }, { perVisitor: 2 })
  assert.equal(second.remaining, 0)
  assert.equal(second.headers['Set-Cookie'], undefined)
  await second.release()
  await assert.rejects(claim({ cookie }, { perVisitor: 2 }), denied(/体验次数/, 43_200))
  assert.equal(rows().length, 2)
  assert.ok(rows().every((r) => !r.active_until && r.visitor === rows()[0].visitor))
  assert.ok(!JSON.stringify(rows()).includes(cookie.split('=')[1]))
  assert.doesNotMatch(JSON.stringify(rows()), /提示词/)
})

test('network bucket resists cleared cookies and spoofed forwarding headers, allowing two variants', async (t) => {
  const { claim, rows } = setup(t)
  const headers = { 'cf-connecting-ip': '192.0.2.10' }
  const options = { perVisitor: 3 }
  const a = await claim(headers, options)
  const b = await claim({ ...headers, cookie: '__Host-forma-guest=fake' }, options)
  assert.ok(b.headers['Set-Cookie'])
  await Promise.all([a.release(), b.release()])
  const spoof = { ...headers, 'x-forwarded-for': '203.0.113.1' }
  await assert.rejects(claim(spoof, options), denied(/频繁/, 10))
  assert.equal((await claim(spoof, { ...options, now: noon + 10_000 })).remaining, 0)
  await assert.rejects(claim(headers, { ...options, now: noon + 20_000 }), denied(/体验次数/, 43_180))
  assert.equal(rows().length, 3)
  assert.doesNotMatch(JSON.stringify(rows()), /192\.0\.2|203\.0\.113/)
})

test('no trusted IP or cookie still enforces a burst cap regardless of forwarding headers', async (t) => {
  const { claim } = setup(t)
  for (let i = 0; i < 2; i++) await (await claim({ 'x-forwarded-for': '192.0.2.' + i })).release()
  await assert.rejects(claim({ 'x-forwarded-for': '192.0.2.3' }), denied(/频繁/, 10))
  assert.equal((await claim({}, { now: noon + 10_000 })).remaining, 5)
})

test('atomic last-slot admission, release, and daily project cap under concurrent anonymous traffic', async (t) => {
  const { claim, rows } = setup(t)
  const enter = (i) => claim({ 'cf-connecting-ip': '192.0.2.' + i }, { daily: 2, concurrency: 1 })
  const responses = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => enter(i)))
  const accepted = responses.filter((r) => r.status === 'fulfilled')
  assert.equal(accepted.length, 1)
  for (const r of responses) if (r.status === 'rejected') denied(/其他作品/, 5)(r.reason)
  assert.equal(accepted[0].value.remaining, 1)
  await accepted[0].value.release()
  const second = await enter(10)
  assert.equal(second.remaining, 0)
  await second.release()
  await assert.rejects(enter(11), denied(/公开生成额度/, 43_200))
  assert.equal(rows().length, 2)
})

test('stranded leases survive midnight, expire, and never let stale release clear a new claim', async (t) => {
  const { claim, rows } = setup(t)
  const midnight = noon + 43_200_000
  const enter = (now) => claim({}, { daily: 1, concurrency: 1, now })
  const stale = await enter(midnight - 1)
  await assert.rejects(enter(midnight), denied(/其他作品/, 5))
  const next = await enter(midnight + 300_000)
  await stale.release()
  assert.equal(rows().length, 1)
  assert.equal(rows()[0].active_until, midnight + 600_000)
  await next.release()
  assert.equal(rows()[0].active_until, 0)
})

test('malformed limits fail closed and paused generation does not spend any budget', async (t) => {
  const { claim, rows } = setup(t)
  await assert.rejects(claim({}, { daily: NaN }), { status: 503 })
  await assert.rejects(claim({}, { concurrency: 0 }), denied(/暂停/, 43_200))
  assert.equal(rows().length, 0)
})

test('long-running jobs keep their lease until completion or their own deadline', async (t) => {
  const { claim, rows } = setup(t)
  const options = { lease: 1080000, concurrency: 1 }
  const running = await claim({}, options)
  assert.equal(rows()[0].active_until, noon + options.lease)
  await assert.rejects(claim({}, { ...options, now: noon + 300001 }), denied(/其他作品/, 5))
  await running.release()
  await claim({}, { ...options, now: noon + 300002 })
  await assert.rejects(claim({}, { lease: -1 }), { status: 503 })
})
