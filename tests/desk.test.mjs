import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate, setTimeout as delay } from 'node:timers/promises'
import { createCoordinator } from '../server/desk-coordinator.mjs'
import { createDeskRunner } from '../server/desk-runner.mjs'
import sharp from 'sharp'
import { fakeD1, fakeR2 } from './hosted-harness.mjs'
import { appSpec, backendIssue } from '../server/app-contract.mjs'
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
  for (const name of [
    '0003_guest_quota',
    '0004_desk',
    '0005_desk_team',
    '0006_desk_trial_retry',
    '0007_app_services',
  ]) {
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
      if (name === 'status' && response.headers.has('set-cookie')) {
        assert.match(
          response.headers.get('set-cookie'),
          /^__Host-forma-desk=[a-f0-9-]{36}\.[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=\d+$/,
        )
      }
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

const team = { ...data, team: true, recipient: 'alex' }
const sha = (value) => createHash('sha256').update(value).digest('hex')

test('verified service pages keep the database across revisions, enforce ownership, and isolate new builds', async (t) => {
  const { admin, bind, env, advance } = setup(t)
  env.BUCKET = fakeR2()
  const visitor = await bind()
  const fields = { name: 'text' }
  const spec = { tickets: { fields, limit: 2, write: 'own', unique: ['name'], onePerVisitor: true } }
  const page = () =>
    '<!doctype html><html><head><title>QA</title></head><body><script type="application/json" id="forma-backend">' +
    JSON.stringify(spec) +
    '</script><script>window.formaDB.list("tickets")</script></body></html>'
  const initial = page()
  const deploy = async (previous) => {
    advance(11000)
    await admin('poll')
    const { id } = await visitor('submit', {
      ...team,
      prompt: '多人共享报名名单',
      previousDigest: previous && sha(previous),
    })
    const job = (await admin('poll')).job
    assert.equal(job.id, id)
    const html = page(),
      digest = sha(html)
    await admin('put', { id, index: 0, part: split(html)[0] })
    await admin('finish', { id, digest, parts: 1, steps: [] })
    const { backend } = await visitor('read', { id })
    await visitor('ack', { id })
    assert.ok(backend)
    return backend
  }
  const client = crypto.randomUUID(),
    other = crypto.randomUUID()
  const call = async (ticket, user, action, body = {}, status = 200) => {
    const res = await deskApi(
      new Request(base + '/api/apps/' + ticket, {
        method: 'POST',
        headers: { origin: base, 'content-type': 'application/json', 'x-forma-visitor': user },
        body: JSON.stringify({ name: 'tickets', action, ...body }),
      }),
      env,
    )
    const payload = await res.json()
    assert.equal(res.status, status, payload.error)
    assert(!JSON.stringify(payload).includes(client))
    return payload
  }
  const one = await deploy()
  assert.equal((await call(one, client, 'page')).html, initial)
  const row = (await call(one, client, 'create', { data: { name: 'Alpha' } })).rows[0]
  assert.equal(row.mine, true)
  assert.equal((await call(one, other, 'list')).rows[0].mine, false)
  await call(one, client, 'create', { data: { name: 'Beta' } }, 409)
  await call(one, other, 'create', { data: { name: 'Alpha' } }, 409)
  await call(one, other, 'remove', row, 403)
  await call(one, other, 'update', row, 403)
  await call(one, other, 'create', { data: { name: 'Bee', unknown: 1 } }, 400)
  fields.note = 'text?'
  const two = await deploy(initial)
  assert.notEqual(one, two)
  assert.deepEqual((await call(two, client, 'list')).rows, [row])
  const next = (await call(two, client, 'update', { ...row, data: { note: 'Ready' } })).rows[0]
  assert.equal(next.data.note, 'Ready')
  await call(two, client, 'remove', row, 409)
  const last = await Promise.allSettled(
    ['Beta', 'Gamma'].map((name) => call(two, crypto.randomUUID(), 'create', { data: { name } })),
  )
  assert.equal(last.filter((x) => x.status === 'fulfilled').length, 1)
  assert.equal((await call(one, other, 'list')).rows.length, 2)
  await call(two, client, 'remove', next)
  assert.equal((await call(one, other, 'list')).rows.length, 1)
  const separate = await deploy()
  assert.deepEqual((await call(separate, client, 'list')).rows, [])
  assert.equal(backendIssue(initial, true), undefined)
  assert.match(backendIssue(html, true), /后端|共享/)
  spec.tickets.write = 'shared'
  assert.match(backendIssue(page(), true, appSpec(initial)), /权限/)
})

test('public access is opt-in, signed and limited to a fixed seven days, including direct submissions', async (t) => {
  const { admin, client, visitor, env, sqlite, advance } = setup(t)
  await admin('poll')
  for (const start of [undefined, '', 'bad', '0', String(Date.now() + 1)]) {
    env.FORMA_CODEX_START = start
    assert.equal((await visitor('status')).reason, 'paused')
  }
  env.FORMA_CODEX_START = String(Date.now())
  const end = Date.now() + 7 * 86400000
  await visitor('status', {}, 403, { origin: 'null' })
  await visitor('status', {}, 403, { 'sec-fetch-site': 'cross-site' })
  const first = await visitor('status', { trial: true, perVisitor: 1000 })
  assert.equal(first.public, true)
  assert.equal(first.trial, undefined)
  assert.deepEqual(
    [first.active, first.online, first.team, first.expiresAt, first.remaining],
    [true, true, true, end, 6],
  )
  const browser = client({ cookie: first.cookie })
  assert.equal((await browser('status')).cookie, undefined)
  for (const op of ['poll', 'put', 'invite', 'revoke', 'pause', 'progress', 'finish'])
    await browser(op, {}, 403)
  await visitor('submit', team, 403)
  await client({ cookie: first.cookie.replace(/\..+$/, '.' + '1'.repeat(64)) })('submit', team, 403)
  await browser('submit', { ...team, trial: true }, 400)
  for (const prompt of [null, ' \n', 'invalid\0', 'bad\ud800', '过'.repeat(4001)])
    await browser('submit', { ...team, prompt }, 400)
  await admin('pause')
  assert.equal((await browser('status')).online, false)
  await browser('submit', team, 503)
  advance(7 * 86400000 - 1)
  await admin('poll')
  assert.equal((await visitor('status')).expiresAt, end)
  advance(1)
  assert.equal((await browser('status')).reason, 'expired')
  assert.equal((await visitor('status')).active, false)
  await browser('submit', team, 403)
  assert.equal(sqlite.prepare('SELECT count(*) n FROM desk_sessions').get().n, 0)
  assert.equal(sqlite.prepare('SELECT count(*) n FROM guest_generations').get().n, 0)
})

test('anonymous team builds deliver art and allow only the same browser to iterate the verified page', async (t) => {
  const { admin, visitor, client, env, sqlite, advance } = setup(t)
  env.FORMA_CODEX_START = String(Date.now())
  await admin('poll')
  const { cookie } = await visitor('status')
  const a = client({ cookie })
  const b = client({ cookie: (await visitor('status')).cookie })
  const request = {
    ...team,
    prompt: '为远足社设计星空观测窗口\n保留＃３号观测点和 12.8° 阈值'.padEnd(4000, '星'),
  }
  const { id, remaining } = await a('submit', request)
  assert.equal(remaining, 5)
  assert.deepEqual((await admin('poll')).job, { ...request, id })
  assert.equal(sqlite.prepare('SELECT prompt FROM desk_jobs WHERE id=?').get(id).prompt, null)
  const steps = [{ actor: 'alex', kind: 'image', title: '生成图片', status: 'done' }]
  const digest = sha(html)
  await admin('progress', { id, phase: 'writing', steps })
  assert.deepEqual((await a('read', { id })).steps, steps)
  await admin('put', { id, index: 0, part: split(html)[0] })
  await admin('finish', { id, digest, parts: 1, steps })
  assert.equal((await a('read', { id })).digest, digest)
  assert.equal((await a('part', { id, index: 0 })).part, split(html)[0])
  await b('read', { id }, 403)
  await b('part', { id, index: 0 }, 403)
  await a('ack', { id })
  const edit = { ...team, previousDigest: digest, prompt: '把月光最弱的区间画成点线，便于黑白打印。' }
  await b('submit', edit, 409)
  await a('submit', { ...edit, previousDigest: sha(html + ' ') }, 409)
  advance(11000)
  const reloaded = client({ cookie })
  const next = await reloaded('submit', edit)
  assert.equal(next.remaining, 4)
  assert.deepEqual((await admin('poll')).job, { ...edit, id: next.id })
  assert.equal(sqlite.prepare('SELECT count(*) n FROM desk_sessions').get().n, 1)
  await admin('revoke')
  await reloaded('read', { id: next.id }, 403)
  await admin('poll')
  await reloaded('submit', edit, 409)
  assert.equal((await reloaded('status')).remaining, 4)
})

test('public and invited traffic share network, concurrency, daily and global limits, including after refresh', async (t) => {
  const { admin, client, visitor, env, advance, sqlite } = setup(t)
  env.FORMA_CODEX_START = String(Date.now())
  const ip = { 'cf-connecting-ip': '192.0.2.1' }
  const invited = await visitor('redeem', await admin('invite'))
  const guest = async (identity) => client({ ...identity, cookie: (await visitor('status')).cookie })
  await admin('poll')
  const a = await guest(ip)
  const pair = await Promise.all([a('submit', data), a('submit', { ...data, variant: 'B' })])
  assert.equal(sqlite.prepare('SELECT count(*) n FROM desk_sessions').get().n, 2)
  const other = await guest({ 'cf-connecting-ip': '192.0.2.2' })
  await other('submit', team, 429)
  for (const job of pair) await a('cancel', { id: job.id })
  const use = async (person) => {
    advance(11000)
    await admin('poll')
    const { id } = await person('submit', team)
    await person('cancel', { id })
  }
  const old = client({ cookie: invited.cookie, ...ip })
  await use(old)
  for (let i = 0; i < 3; i++) await use(a)
  for (const test of [a, old, await guest(ip)]) {
    assert.equal((await test('status')).remaining, 0)
    await test('submit', team, 429)
  }
  for (let i = 0; i < 3; i++) {
    const person = await guest({ 'cf-connecting-ip': '192.0.2.' + (i + 3) })
    for (let j = 0; j < 6; j++) await use(person)
  }
  assert.equal((await admin('poll')).stats.remaining, 0)
  assert.equal((await other('status')).remaining, 0)
  await other('submit', data, 429)
  assert.equal(sqlite.prepare('SELECT count(*) n FROM guest_generations').get().n, 24)
  advance(86400000)
  assert.equal((await a('status')).remaining, 6)
})

function split(value) {
  const bytes = Buffer.from(value)
  const chunks = []
  for (let i = 0; i < bytes.length; i += 384 * 1024)
    chunks.push(bytes.subarray(i, i + 384 * 1024).toString('base64'))
  return chunks
}

test('team workflow preserves signed snapshots and chunked output, exact cross-session isolation and digest-only edits', async (t) => {
  const { admin, bind, sqlite, advance } = setup(t)
  const a = await bind(),
    b = await bind()
  await admin('poll')
  await a('submit', { ...team, previous: html }, 400)
  await a('submit', { ...team, recipient: 'other' }, 400)
  await a('submit', { ...team, previousDigest: 'wrong' }, 400)
  await a('submit', { ...team, command: 'cat' }, 400)
  const { id } = await a('submit', team)
  assert.deepEqual((await admin('poll')).job, { id, ...team })
  const steps = [
    { id: 's1', actor: 'alex', kind: 'image', image: { originalDigest: 'b'.repeat(64) }, status: 'done' },
  ]
  await a('progress', { id, phase: 'writing', steps }, 403)
  await admin('progress', { id, phase: 'writing', steps })
  await admin('progress', { id, phase: 'writing' })
  assert.deepEqual((await a('read', { id })).steps, steps)
  await admin('progress', { id, phase: 'writing', steps: ['x'.repeat(751 * 1024)] }, 413)
  await admin('progress', { id, phase: 'writing', steps: {} }, 400)
  await b('read', { id }, 404)
  advance(600000)
  const page = html.replace('添加任务', '雪'.repeat(721000))
  const chunks = split(page),
    digest = sha(page)
  assert.ok(chunks.length > 4)
  const index = 0,
    part = chunks[0]
  await a('put', { id, index, part }, 403)
  assert.equal((await admin('put', { id, index, part })).ok, true)
  assert.equal((await admin('put', { id, index, part })).ok, true)
  assert.equal((await admin('put', { id, index, part: 'YQ==' })).ok, false)
  const finish = { id, parts: chunks.length, digest, steps }
  await admin('finish', finish, 409)
  for (let i = 1; i < chunks.length; i++)
    assert.equal((await admin('put', { id, index: i, part: chunks[i] })).ok, true)
  await admin('finish', { ...finish, digest: sha(html) }, 400)
  await a('part', { id, index }, 404)
  assert.equal((await admin('finish', finish)).ok, true)
  assert.equal((await admin('put', { id, index, part })).cancelled, true)
  const done = await a('read', { id })
  assert.equal(done.html, undefined)
  assert.deepEqual([done.phase, done.parts, done.digest, done.steps], ['done', chunks.length, digest, steps])
  await b('part', { id, index }, 404)
  for (let i = 0; i < chunks.length; i++) assert.equal((await a('part', { id, index: i })).part, chunks[i])
  await a('ack', { id })
  await a('part', { id, index }, 404)
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM desk_parts').get().n, 0)
  const edit = { ...team, previousDigest: digest, prompt: update.prompt }
  await admin('poll')
  await b('submit', edit, 409)
  await a('submit', { ...edit, previousDigest: sha(page + ' ') }, 409)
  const second = await a('submit', edit)
  assert.deepEqual((await admin('poll')).job, { id: second.id, ...edit })
})

test('team transfer rejects incomplete, malformed and unsafe pages and clears failed, cancelled and expired payloads', async (t) => {
  const { admin, bind, sqlite, advance } = setup(t)
  const a = await bind()
  const size = () => sqlite.prepare('SELECT count(*) n FROM desk_parts').get().n
  const open = async () => {
    advance(11000)
    await admin('poll')
    const { id } = await a('submit', team)
    await admin('poll')
    return id
  }
  const id = await open()
  for (const [index, part] of [
    [-1, 'YQ=='],
    [0, '?'],
    [0, 'Zh=='],
    [0, ''],
    [43, 'YQ=='],
    [0, []],
  ])
    await admin('put', { id, index, part }, 400)
  await admin('put', { id, index: 42, part: 'A'.repeat(384 * 1024) }, 413)
  const page = html.replace('localStorage', 'notStorage')
  await admin('put', { id, index: 0, part: split(page)[0] })
  await admin('finish', { id, parts: 1, digest: sha(page) }, 400)
  await admin('finish', { id, parts: 1, digest: sha(page), html }, 400)
  await admin('finish', { id, error: 'failed' })
  assert.equal(size(), 0)
  const next = await open()
  await admin('put', { id: next, index: 0, part: split(html)[0] })
  assert.equal(size(), 1)
  await a('cancel', { id: next })
  assert.equal(size(), 0)
  const last = await open()
  await admin('put', { id: last, index: 0, part: split(html)[0] })
  advance(18 * 60000)
  await a('read', { id: last }, 404)
  assert.equal(size(), 0)
})

test('one signed acceptance invitation is team-only and has two credits without enlarging the public budget', async (t) => {
  const { admin, bind, visitor, client, advance } = setup(t)
  const headers = { 'cf-connecting-ip': '192.0.2.1' }
  const a = await bind()
  for (let i = 0; i < 6; i++) {
    advance(11000)
    await admin('poll')
    const { id } = await a('submit', data, 200, headers)
    await a('cancel', { id })
  }
  await a('submit', team, 429, headers)
  await a('invite', { trial: true }, 403)
  const claims = await Promise.all([
    admin('invite', { trial: true }, [200, 409]),
    admin('invite', { trial: true }, [200, 409]),
  ])
  assert.deepEqual(claims.map((r) => r.status).sort(), [200, 409])
  const { token } = claims.find((r) => r.status === 200)
  const browser = await visitor('redeem', { token })
  assert.equal(browser.trial, true)
  assert.equal(browser.expiresAt, Date.UTC(2026, 10, 3))
  const trial = client({ cookie: browser.cookie, ...headers })
  assert.equal((await trial('status')).trial, true)
  await trial('submit', data, 403)
  await a('submit', { ...team, trial: true }, 400)
  for (let i = 0; i < 2; i++) {
    const { id, remaining } = await trial('submit', team)
    assert.equal(remaining, 1 - i)
    await trial('cancel', { id })
  }
  advance(11000)
  await trial('submit', team, 429)
  assert.equal((await admin('poll')).stats.remaining, 16)
  await a('submit', team, 429, headers)
  await admin('revoke')
  await admin('invite', { trial: true }, 409)
  advance(86400000)
  await admin('invite', { trial: true }, 409)
})

test('host retries a lost part receipt without rerunning the team, then edits after a restart', async (t) => {
  const { admin, bind, env, advance } = setup(t)
  const dir = mkdtempSync(join(tmpdir(), 'forma-ledger-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const original =
    'data:image/png;base64,' +
    (
      await sharp({ create: { width: 640, height: 480, channels: 3, background: '#487' } })
        .png()
        .toBuffer()
    ).toString('base64')
  const document = html.replace('<body>', '<body><img src="' + original + '">' + '礼物'.repeat(281000))
  const calls = []
  const options = {
    dir,
    secret: env.FORMA_DESK_SECRET,
    teamGenerate: async ({ previous }, _, phase, emit) => {
      calls.push(sha(previous))
      phase('writing')
      emit({
        id: 'one',
        title: '生成图片',
        actor: 'alex',
        kind: 'image',
        status: 'done',
        at: Date.now(),
        image: { name: 'test', id: 'art', src: original, width: 640, height: 480 },
      })
      return previous ? previous.replace('添加任务', '再次添加') : document
    },
  }
  const guest = await bind()
  await admin('poll')
  const { id } = await guest('submit', team)
  let dropped = false
  const puts = []
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const controller = createCoordinator({
    runner: createDeskRunner(options),
    notify: () => {},
    request: async (action, payload) => {
      const reply = await admin(action, payload)
      if (action === 'put') {
        puts.push(payload.index)
        if (!dropped && payload.index === 1) {
          dropped = true
          throw Error('disconnected')
        }
      }
      return reply
    },
  })
  t.after(() => controller.close())
  controller.setConnected(true)
  for (let i = 0; i < 150; i++) {
    await setImmediate()
    if (dropped && !controller.snapshot().jobs.length) break
    t.mock.timers.tick(2500)
    await delay(4)
  }
  const done = await guest('read', { id })
  assert.equal(done.phase, 'done')
  assert.equal(done.digest, sha(document))
  assert.equal(done.steps[0].image.originalDigest, sha(original))
  assert.match(done.steps[0].image.src, /^data:image\/webp;/)
  assert.deepEqual(puts.sort(), [0, 0, 1, 1, 2, 2, 3, 4])
  const chunks = []
  for (let index = 0; index < done.parts; index++)
    chunks.push(Buffer.from((await guest('part', { id, index })).part, 'base64'))
  assert.equal(sha(Buffer.concat(chunks)), sha(document))
  await guest('ack', { id })
  controller.close()
  const bytes = readFileSync(join(dir, 'desk-runner.sqlite'))
  assert.equal(bytes.includes(original), false)
  const edit = { ...team, prompt: update.prompt, previousDigest: done.digest }
  const { id: next } = await guest('submit', edit)
  const { job } = await admin('poll')
  const other = createDeskRunner({ ...options, secret: crypto.randomUUID() })
  try {
    assert.throws(() => other.start(job))
  } finally {
    other.stop()
  }
  const runner = createDeskRunner(options)
  t.after(() => runner.stop())
  assert.throws(() => runner.start({ ...job, previous: document }))
  runner.start(job)
  for (let i = 0; i < 150 && runner.state(next).phase === 'writing'; i++) await delay(4)
  assert.equal(runner.state(next).phase, 'done')
  assert.deepEqual(calls, [sha(''), sha(document)])
  advance(7 * 86400000)
  assert.throws(() => runner.start({ ...job, id: crypto.randomUUID() }), /到期/)
})

test('a single authorized retry only benefits the bound trial and still counts the failed job', async (t) => {
  const { admin, bind, visitor, client, sqlite, advance } = setup(t)
  const regular = await bind()
  const { token } = await admin('invite', { trial: true })
  const trial = client({ cookie: (await visitor('redeem', { token })).cookie })
  await admin('poll')
  const first = await trial('submit', team)
  await admin('poll')
  await admin('finish', { id: first.id, error: 'failed' })
  assert.equal(first.remaining, 1)
  assert.equal((await trial('status')).trialRetry, false)
  const credit = readFileSync(new URL('../drizzle/0006_desk_trial_retry.sql', import.meta.url), 'utf8').split(
    '--> statement-breakpoint',
  )[1]
  sqlite.exec(credit)
  assert.equal((await trial('status')).trialRetry, true)
  assert.equal((await regular('status')).trialRetry, undefined)
  for (let i = 1; i >= 0; i--) {
    advance(11000)
    await admin('poll')
    const { id, remaining } = await trial('submit', team)
    assert.equal(remaining, i)
    await trial('cancel', { id })
  }
  advance(11000)
  await trial('submit', team, 429)
  assert.equal((await admin('poll')).stats.remaining, 21)
  assert.equal((await regular('submit', data)).remaining, 5)
})
