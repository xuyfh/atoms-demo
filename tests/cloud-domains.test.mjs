import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { fakeD1 } from './hosted-harness.mjs'
import { hostedDomains } from '../server/hosted-domains.mjs'
import { createDomains } from '../server/cloud-domains.mjs'

const host = 'lucky.example.com'
const target = 'apps.example.net'
function workspace(t, options = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec("CREATE TABLE projects(id TEXT PRIMARY KEY); INSERT INTO projects VALUES('a'),('b');")
  const events = []
  const dns = { txt: [], cname: [target] }
  const resolver = {
    async resolveTxt(name) {
      assert.equal(name, '_forma.' + host + '.')
      return dns.txt
    },
    async resolveCname(name) {
      assert.equal(name, host + '.')
      return dns.cname
    },
  }
  let clock = 1_000_000
  const readRevision = (id, n) => ([1, 2].includes(n) ? { name: 'game', html: id + n } : null)
  const service = createDomains(db, {
    readRevision,
    broadcast: (...args) => events.push(args),
    origin: 'https://studio.example.net',
    target,
    now: () => clock,
    resolver,
    recheck: (req) => req.granted,
    ...options,
  })
  t.after(() => {
    service.close()
    db.close()
  })
  const req = { granted: true }
  function call(method, tail = '', body, role = 'owner', project = 'a') {
    return service.route({
      req,
      user: { id: 'u' },
      role,
      method,
      parts: ['projects', project, 'domains', ...tail.split('/').filter(Boolean)],
      body,
    })
  }
  const add = async (project = 'a') =>
    (await call('POST', '', { hostname: host }, 'owner', project)).domains[0]
  const verify = (id, project = 'a') => call('POST', id + '/verify', {}, 'owner', project)
  return {
    ...service,
    events,
    call,
    add,
    verify,
    dns,
    req,
    advance: (ms) => {
      clock += ms
    },
  }
}

test('publication pins a saved revision; unpublishing removes public access without deleting revisions', async (t) => {
  const s = workspace(t)
  assert.equal(s.published('a'), null)
  for (const role of ['editor', 'viewer', null]) {
    await assert.rejects(s.call('PUT', 'publication', { version: 1 }, role), { status: 403 })
    await assert.rejects(s.call('POST', '', { hostname: host }, role), { status: 403 })
  }
  await assert.rejects(s.call('PUT', 'publication', { version: '1' }), { status: 400 })
  await assert.rejects(s.call('PUT', 'publication', { version: 3 }), { status: 404 })
  await s.call('PUT', 'publication', { version: 1 })
  assert.equal(s.published('a').html, 'a1')
  assert.equal(s.published('b'), null)
  assert.equal((await s.call('GET', '', {}, 'viewer')).publication.version, 1)
  await s.call('PUT', 'publication', { version: 2 })
  assert.equal(s.published('a').html, 'a2')
  await s.call('DELETE', 'publication')
  assert.equal(s.published('a'), null)
  assert.deepEqual(s.events, [
    ['a', { type: 'domains' }],
    ['a', { type: 'domains' }],
    ['a', { type: 'domains' }],
  ])
})

test('hostname normalization only accepts a concrete subdomain separate from the studio and ingress', async (t) => {
  const s = workspace(t)
  for (const hostname of [
    'example.net',
    '*.example.net',
    '127.0.0.1',
    '0x7F.0.1',
    'foo.bar.localhost',
    '-hi.x.y',
    'a..x.y',
    '%61.b.com',
    'abc.example.com:7000',
    'x@y.foo.bar',
    target,
    'studio.example.net',
    'https://' + host,
    host + '/path',
    host + '..',
    'a'.repeat(64) + '.x.y',
  ]) {
    await assert.rejects(s.call('POST', '', { hostname }), { status: 400 })
  }
  const entry = (await s.call('POST', '', { hostname: ' LUCKY.EXAMPLE.COM. ' })).domains[0]
  assert.equal(entry.hostname, host)
  assert.equal(entry.txt, '_forma.' + host)
  assert.equal(entry.verified, false)
  await assert.rejects(s.add(), { status: 409 })
  const chinese = (await s.call('POST', '', { hostname: '礼物.example.com' })).domains[0]
  assert.match(chinese.hostname, /^xn--\w+\.example\.com$/)
  assert.equal((await s.call('GET', '', {}, 'editor')).domains.length, 0)
})

test('a CNAME by itself cannot claim a host; publishing, updating, unpublishing and detaching affect routing', async (t) => {
  const s = workspace(t)
  const row = await s.add()
  assert.equal(s.allowed(host), false)
  await assert.rejects(s.verify(row.id), { status: 422 })
  s.dns.txt = [[row.value.slice(0, 20), row.value.slice(20)]]
  s.dns.cname = ['other.example.net']
  await assert.rejects(s.verify(row.id), { status: 422 })
  s.dns.cname = [target.toUpperCase() + '.']
  assert.ok((await s.verify(row.id)).domains[0].verified)
  assert.equal(s.allowed(host), false)
  await s.call('PUT', 'publication', { version: 1 })
  assert.ok(s.allowed(host))
  assert.equal(s.lookup(host.toUpperCase() + '.').html, 'a1')
  assert.equal(s.lookup('www.' + host), null)
  assert.equal((await s.call('GET', '', {}, 'viewer')).domains[0].value, undefined)
  await s.call('PUT', 'publication', { version: 2 })
  assert.equal(s.lookup(host).html, 'a2')
  await s.call('DELETE', 'publication')
  assert.equal(s.allowed(host), false)
  assert.equal(s.lookup(host), null)
  await s.call('PUT', 'publication', { version: 1 })
  await assert.rejects(s.call('DELETE', row.id, {}, 'owner', 'b'), { status: 404 })
  await assert.rejects(s.call('DELETE', row.id, {}, 'editor'), { status: 403 })
  await s.call('DELETE', row.id)
  assert.equal(s.lookup(host), null)
  assert.equal(s.published('a').html, 'a1')
  const next = await s.add()
  assert.notEqual(row.value, next.value)
  await assert.rejects(s.verify(next.id), { status: 422 })
})

test('proof ownership, session recheck, stale verification and cross-project transfer are independent', async (t) => {
  const s = workspace(t)
  const a = await s.add()
  const b = await s.add('b')
  s.dns.txt = [[a.value]]
  await s.call('PUT', 'publication', { version: 1 })
  await s.call('PUT', 'publication', { version: 2 }, 'owner', 'b')
  s.req.granted = false
  await assert.rejects(s.verify(a.id), { status: 403 })
  assert.equal(s.allowed(host), false)
  s.req.granted = true
  await s.verify(a.id)
  await assert.rejects(s.verify(b.id, 'b'), { status: 422 })
  s.dns.txt.push([b.value])
  await assert.rejects(s.verify(b.id, 'b'), { status: 409 })
  assert.equal(s.lookup(host).html, 'a1')
  s.dns.txt = [[b.value]]
  await s.verify(b.id, 'b')
  assert.equal(s.lookup(host).html, 'b2')
  assert.equal((await s.call('GET')).domains[0].verified, false)
  s.advance(31 * 60 * 1000)
  assert.equal(s.allowed(host), false)
  await s.verify(b.id, 'b')
  assert.equal(s.allowed(host), true)
  s.dns.cname = []
  await assert.rejects(s.verify(b.id, 'b'), { status: 422 })
  assert.equal(s.allowed(host), false)
})

test('retiring a challenge during DNS lookup prevents the stale result from activating a replacement', async (t) => {
  const answer = Promise.withResolvers()
  const s = workspace(t, {
    resolver: { resolveTxt: () => answer.promise, resolveCname: async () => [target] },
  })
  const row = await s.add()
  const pending = s.verify(row.id)
  await s.call('DELETE', row.id)
  await s.add()
  answer.resolve([[row.value]])
  await assert.rejects(pending, { status: 409 })
  assert.equal((await s.call('GET')).domains[0].verified, false)
})

test('without an ingress target local publishing still works and never claims a live hostname', async (t) => {
  const s = workspace(t, { target: '' })
  const row = await s.add()
  await s.call('PUT', 'publication', { version: 1 })
  assert.equal(s.published('a').html, 'a1')
  await assert.rejects(s.verify(row.id), { status: 409 })
  assert.equal(s.allowed(host), false)
})

test('the periodic resolver renews valid DNS, fails closed after a timeout and revokes a removed TXT', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let tokens = []
  let unavailable = false
  const resolver = {
    async resolveCname() {
      return [target]
    },
    async resolveTxt() {
      if (unavailable) throw Object.assign(Error('timeout'), { code: 'ETIMEOUT' })
      return tokens
    },
  }
  const s = workspace(t, { resolver })
  const row = await s.add()
  tokens = [[row.value]]
  await s.call('PUT', 'publication', { version: 1 })
  await s.verify(row.id)
  async function advance(minutes) {
    s.advance(minutes * 60000)
    t.mock.timers.tick(60000)
    await new Promise((resolve) => setImmediate(resolve))
  }
  await advance(11)
  unavailable = true
  await advance(20)
  assert.equal(s.allowed(host), true)
  await advance(11)
  assert.equal(s.allowed(host), false)
  unavailable = false
  await advance(1)
  assert.equal(s.allowed(host), true)
  tokens = []
  await advance(11)
  assert.equal(s.allowed(host), false)
  assert.equal(s.published('a').html, 'a1')
})

test('Sites keeps the release and event counter together, rechecks D1 roles and never fabricates domain bindings', async (t) => {
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  sql.exec(`
  CREATE TABLE projects(id TEXT PRIMARY KEY, domain_epoch INTEGER, published_version INTEGER, published_at INTEGER);
  CREATE TABLE members(project_id TEXT, user_id TEXT, role TEXT);
  CREATE TABLE versions(project_id TEXT, version INTEGER);
  INSERT INTO projects VALUES ('a',0,NULL,NULL),('b',0,NULL,NULL);
  INSERT INTO members VALUES ('a','u','owner'),('a','v','viewer'),('b','v','owner');
  INSERT INTO versions VALUES ('a',1),('b',2);
 `)
  const db = fakeD1(sql)
  const origin = 'https://studio.example.com'
  const ctx = { db, origin, role: 'owner', user: { id: 'u' }, parts: ['projects', 'a', 'domains'] }
  const read = () => hostedDomains({ ...ctx, method: 'GET' })
  const mutate = (method, version, other = {}) =>
    hostedDomains({ ...ctx, method, parts: [...ctx.parts, 'publication'], body: { version }, ...other })
  const status = await read()
  assert.deepEqual(status.site, { url: origin + '/' })
  assert.equal(status.publication, null)
  assert.deepEqual(status.domains, [])
  await assert.rejects(hostedDomains({ ...ctx, method: 'POST', body: { hostname: host } }), { status: 405 })
  await assert.rejects(mutate('PUT', 2), { status: 404 })
  await assert.rejects(mutate('PUT', 1, { role: 'viewer' }), { status: 403 })
  await assert.rejects(mutate('PUT', 1, { user: { id: 'v' } }), { status: 403 })
  assert.equal((await mutate('PUT', 1)).publication.version, 1)
  assert.equal((await read()).publication.version, 1)
  await assert.rejects(mutate('DELETE', undefined, { user: { id: 'v' } }), { status: 403 })
  assert.equal((await mutate('DELETE')).publication, null)
  assert.deepEqual(
    sql
      .prepare('SELECT domain_epoch FROM projects ORDER BY id')
      .all()
      .map((r) => r.domain_epoch),
    [2, 0],
  )
})
