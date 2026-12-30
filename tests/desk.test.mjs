import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { fakeD1 } from './hosted-harness.mjs'
import { deskBrief } from '../src/desk-brief.mjs'
import { deskApi } from '../server/desk.mjs'

const base = 'https://studio.example'
const html =
  '<!doctype html><html><body><button>添加任务</button><script>localStorage.setItem("t","[]")</script></body></html>'
const data = { prompt: deskBrief('做一个计数器', false), variant: 'A' }
const update = { prompt: deskBrief('按钮改为加二', true), variant: 'A', previous: html }

function signed(secret, action, text, time = Date.now()) {
  const mac = createHmac('sha256', secret)
    .update(time + '\n' + action + '\n' + text)
    .digest('hex')
  return { 'x-forma-desk': time + '.' + mac }
}

function setup(t) {
  let date = Date.UTC(2026, 10, 2, 12)
  t.mock.method(Date, 'now', () => date)
  const sqlite = new DatabaseSync(':memory:')
  t.after(() => sqlite.close())
  for (const name of ['0003_guest_quota', '0004_desk']) {
    const source = readFileSync(new URL('../drizzle/' + name + '.sql', import.meta.url), 'utf8')
    for (const sql of source.split('--> statement-breakpoint')) sqlite.prepare(sql.trim()).run()
  }
  const key = crypto.randomUUID()
  const env = { DB: fakeD1(sqlite), FORMA_DESK_SECRET: key }
  const client =
    (identity = {}) =>
    async (name, body = {}, code = 200, headers = {}) => {
      const text = typeof body === 'string' ? body : JSON.stringify(body)
      const response = await deskApi(
        new Request(base + '/api/desk/' + name, {
          method: 'POST',
          headers: { origin: base, 'content-type': 'application/json', ...identity, ...headers },
          body: text,
        }),
        env,
      )
      const payload = await response.json()
      assert.ok(
        [code].flat().includes(response.status),
        response.status + ' ' + name + ' ' + JSON.stringify(payload).slice(0, 160),
      )
      assert.match(response.headers.get('cache-control'), /no-store/)
      if (name === 'redeem' && response.ok)
        assert.match(
          response.headers.get('set-cookie'),
          /^__Host-forma-desk=[a-f0-9-]{36}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=\d+$/,
        )
      return {
        ...payload,
        status: response.status,
        cookie: response.headers.get('set-cookie')?.split(';')[0],
      }
    }
  const visitor = client()
  const admin = (name, body = {}, code = 200, headers = {}) =>
    visitor(name, body, code, { ...signed(key, name, JSON.stringify(body)), ...headers })
  async function bind() {
    const { token } = await admin('invite')
    const { cookie } = await visitor('redeem', { token })
    return client({ cookie })
  }
  return {
    admin,
    visitor,
    client,
    bind,
    sqlite,
    env,
    advance: (ms) => {
      date += ms
    },
  }
}

test('only fresh HMACs for the requested owner action and exact JSON bytes are accepted', async (t) => {
  const { visitor, env } = setup(t)
  const secret = env.FORMA_DESK_SECRET
  await visitor('invite', {}, 403, { 'x-forma-desk': secret })
  await visitor('invite', {}, 403, signed(secret, 'poll', '{}'))
  await visitor('invite', {}, 403, signed(secret, 'invite', '{ }'))
  await visitor('invite', {}, 403, signed(secret, 'invite', '{}', Date.now() - 30001))
  await visitor('invite', {}, 403, signed(secret, 'invite', '{}', Date.now() + 30001))
  await visitor('invite', '{ }', 200, signed(secret, 'invite', '{ }', Date.now() - 30000))
  await visitor('invite', {}, 200, signed(secret, 'invite', '{}', Date.now() + 30000))
})

test('pause stops admission without voiding invites or interrupting accepted jobs', async (t) => {
  const { admin, bind, visitor, advance } = setup(t)
  const existing = await bind()
  const { token } = await admin('invite')
  await admin('poll')
  const { id } = await existing('submit', data)
  await admin('poll')
  await admin('pause')
  advance(9000)
  assert.equal((await admin('progress', { id, phase: 'writing' })).cancelled, false)
  await admin('finish', { id, html })
  assert.equal((await existing('read', { id })).html, html)
  assert.equal((await existing('status')).online, false)
  await existing('submit', data, 503)
  assert.equal((await visitor('redeem', { token })).online, false)
  await admin('poll')
  assert.equal((await existing('status')).online, true)
  await existing('submit', data)
})

test('owner-only actions and atomic, browser-bound redemption', async (t) => {
  const { admin, visitor, env, client, sqlite } = setup(t)
  for (const action of ['invite', 'revoke', 'pause', 'poll', 'progress', 'finish'])
    await visitor(action, {}, 403)
  for (const action of ['submit', 'read', 'ack', 'cancel'])
    await visitor(action, { id: crypto.randomUUID() }, 403)
  await admin('invite', {}, 403, { origin: 'null' })
  await admin('invite', {}, 403, { 'sec-fetch-site': 'cross-site' })
  await admin('invite', {}, 415, { 'content-type': 'text/plain' })
  const { token, expiresAt } = await admin('invite')
  assert.equal(expiresAt - Date.now(), 7 * 86400000)
  await visitor('redeem', { token: [token] }, 400)
  const claims = await Promise.all([
    visitor('redeem', { token }, [200, 410]),
    visitor('redeem', { token }, [200, 410]),
  ])
  assert.deepEqual(claims.map((r) => r.status).sort(), [200, 410])
  const cookie = claims.find((r) => r.status === 200).cookie
  assert.match(cookie, /^__Host-forma-desk=/)
  assert.equal((await visitor('status')).active, false)
  const browser = client({ cookie })
  assert.equal((await browser('status')).active, true)
  const stored = sqlite.prepare('SELECT * FROM desk_sessions').get()
  assert.equal(stored.invite, null)
  assert.ok(!JSON.stringify(stored).includes(cookie.split('=')[1]))
  assert.ok(!JSON.stringify(stored).includes(env.FORMA_DESK_SECRET))
  env.FORMA_DESK_SECRET = crypto.randomUUID()
  assert.equal((await browser('status')).active, false)
  await admin('poll', {}, 403)
  env.FORMA_DESK_SECRET = ''
  await visitor('invite', {}, 503)
  assert.equal((await browser('status')).active, false)
})

test('FIFO single claim, immediate input erasure, HTML delivery, ack and session-bound iteration', async (t) => {
  const { admin, bind, sqlite } = setup(t)
  const a = await bind(),
    b = await bind()
  await a('submit', data, 503)
  assert.deepEqual((await admin('poll')).stats, { bound: 2, invited: 2, queued: 0, remaining: 24 })
  await a('submit', { ...data, previous: html }, 400)
  await a('submit', { ...data, prompt: '做一个计数器' }, 400)
  await a('submit', update, 409)
  await a('submit', { ...data, prompt: 'x'.repeat(4001) }, 400)
  await a('submit', { ...data, previous: '汉'.repeat(22000) }, 413)
  await a('submit', { ...data, command: 'anything' }, 400)
  const { id, remaining } = await a('submit', data)
  assert.equal(remaining, 5)
  assert.equal((await a('read', { id })).phase, 'queued')
  await b('read', { id }, 404)
  await b('ack', { id })
  await b('cancel', { id })
  const both = await Promise.all([admin('poll'), admin('poll')])
  assert.deepEqual(both.map((s) => s.job).filter(Boolean), [{ id, ...data, previous: '' }])
  assert.equal(sqlite.prepare('SELECT prompt FROM desk_jobs').get().prompt, null)
  assert.equal((await admin('progress', { id, phase: 'writing' })).cancelled, false)
  assert.equal((await a('read', { id })).phase, 'writing')
  await admin('finish', { id, html: 'secret' }, 400)
  assert.ok((await admin('finish', { id, html })).ok)
  await b('read', { id }, 404)
  await b('ack', { id })
  assert.equal((await a('read', { id })).html, html)
  await a('ack', { id })
  await a('read', { id }, 404)
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM desk_jobs').get().n, 0)
  await b('submit', update, 409)
  await a('submit', { ...update, previous: html + ' ' }, 409)
  const edit = await a('submit', update)
  assert.equal((await admin('poll')).job.previous, html)
  await admin('finish', { id: edit.id, error: 'failed' })
  assert.equal((await a('read', { id: edit.id })).phase, 'failed')
  assert.equal(sqlite.prepare('SELECT max(active_until) AS n FROM guest_generations').get().n, 0)
})

test('jobs honour concurrency, cancellation, heartbeat, deadlines and revocation', async (t) => {
  const { admin, bind, visitor, advance, sqlite } = setup(t)
  const a = await bind(),
    b = await bind()
  await admin('poll')
  const one = await a('submit', data),
    two = await a('submit', data)
  await b('submit', data, 429)
  assert.equal((await admin('poll')).job.id, one.id)
  await a('cancel', { id: one.id })
  assert.equal((await admin('progress', { id: one.id, phase: 'writing' })).cancelled, true)
  assert.equal((await admin('finish', { id: one.id, html })).cancelled, true)
  assert.equal((await a('read', { id: one.id })).phase, 'cancelled')
  const three = await b('submit', data)
  advance(46000)
  assert.equal((await a('status')).online, false)
  await a('submit', data, 503)
  advance(214000)
  await a('read', { id: two.id }, 404)
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM desk_jobs').get().n, 0)
  assert.equal((await admin('poll')).job, null)
  await b('read', { id: three.id }, 404)
  const next = await a('submit', data)
  await admin('poll')
  const { token } = await admin('invite')
  await admin('revoke')
  await visitor('redeem', { token }, 410)
  assert.equal((await admin('progress', { id: next.id, phase: 'checking' })).cancelled, true)
  await a('read', { id: next.id }, 403)
  assert.equal((await b('status')).active, false)
  assert.equal(sqlite.prepare('SELECT max(active_until) AS n FROM guest_generations').get().n, 0)
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM desk_jobs').get().n, 0)
})

test('daily bound visitor quota, reset, session expiry and stale output cleanup', async (t) => {
  const { admin, bind, advance, sqlite } = setup(t)
  const a = await bind()
  for (let i = 0; i < 6; i++) {
    await admin('poll')
    const { id } = await a('submit', data)
    await admin('poll')
    await admin('finish', { id, html })
    advance(11000)
  }
  await a('submit', data, 429)
  advance(86400000)
  await admin('poll')
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM desk_jobs').get().n, 0)
  await a('submit', data)
  advance(6 * 86400000)
  assert.equal((await a('status')).active, false)
  await admin('poll')
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM desk_outputs').get().n, 0)
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM desk_jobs').get().n, 0)
})

test('daily global budget spans all invitations, including cancelled jobs', async (t) => {
  const { admin, bind, advance } = setup(t)
  for (let i = 0; i < 4; i++) {
    const browser = await bind()
    for (let j = 0; j < 6; j++) {
      await admin('poll')
      const { id } = await browser('submit', data)
      await browser('cancel', { id })
      advance(11000)
    }
  }
  const next = await bind()
  assert.equal((await admin('poll')).stats.remaining, 0)
  assert.match((await next('submit', data, 429)).error, /公开生成额度/)
})
