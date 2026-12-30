import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createAccess } from '../server/cloud-access.mjs'
import { MAX_HTML } from '../src/limits.mjs'

const password = randomBytes(24).toString('base64url')
const initial = { name: '冬日项目', html: '\ufeff<!doctype html>\r\n<h1>欢迎 🎁</h1>' }

function fixture(t, persistent = false) {
  const root = persistent ? mkdtempSync(join(tmpdir(), 'forma-access-')) : undefined
  const records = []
  const result = { records }
  function open() {
    result.db?.close()
    const db = new DatabaseSync(root ? join(root, 'team.sqlite') : ':memory:')
    result.db = db
    result.access = createAccess(db, { secure: true, broadcast: (id, event) => records.push({ id, event }) })
  }
  open()
  t.after(() => {
    result.db.close()
    if (root) rmSync(root, { recursive: true, force: true })
  })
  function client() {
    const req = { headers: {}, socket: { remoteAddress: '127.0.0.1' } }
    const res = {
      setHeader(name, value) {
        assert.equal(name, 'Set-Cookie')
        assert.match(value, /^__Host-forma_session=/)
        assert.match(value, /; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/)
        req.headers.cookie = value.split(';')[0]
      },
    }
    async function call(method, path, body) {
      const output = await result.access.route({
        req,
        res,
        method,
        parts: path.split('/'),
        body,
        user: result.access.user(req),
      })
      return output === undefined ? undefined : JSON.parse(JSON.stringify(output))
    }
    async function register(name) {
      const { user } = await call('POST', 'register', { name, password })
      assert.deepEqual(Object.keys(user).sort(), ['id', 'name'])
      return user.id
    }
    return { req, call, register }
  }
  return Object.assign(result, { client, open })
}

test('account sessions survive restart, rotate on login and are invalidated on logout or expiry', async (t) => {
  const suite = fixture(t, true)
  const { req, call, register } = suite.client()
  assert.deepEqual(await call('GET', 'session'), { user: null })
  await assert.rejects(call('GET', 'projects'), { status: 401 })
  await assert.rejects(call('POST', 'register', { name: 'Test', password: 'too short' }), { status: 400 })
  await assert.rejects(register('invalid name'), { status: 400 })
  const id = await register('Ａlex-测试')
  const profile = { id, name: 'Alex-测试' }
  const cookie = req.headers.cookie
  const stored = suite.db.prepare('SELECT * FROM users').get()
  assert.equal(stored.salt.length, 16)
  assert.equal(stored.password_hash.length, 32)
  assert.ok(!JSON.stringify(stored).includes(password))
  assert.notEqual(suite.db.prepare('SELECT digest FROM sessions').get().digest, cookie.split('=')[1])
  suite.open()
  assert.deepEqual((await call('GET', 'session')).user, profile)
  await assert.rejects(register('alex-测试'), { status: 409 })
  await assert.rejects(call('POST', 'login', { name: 'alex-测试', password: password + 'x' }), {
    status: 401,
  })
  assert.deepEqual(await call('POST', 'login', { name: 'alex-测试', password }), { user: profile })
  assert.notEqual(req.headers.cookie, cookie)
  assert.equal(suite.access.user({ headers: { cookie } }), null)
  const current = req.headers.cookie
  assert.equal(suite.access.user({ headers: { cookie: current + '; ' + current } }), null)
  assert.deepEqual(await call('POST', 'logout'), { ok: true })
  assert.equal(suite.access.user({ headers: { cookie: current } }), null)
  await call('POST', 'login', { name: 'alex-测试', password })
  suite.db.exec('UPDATE sessions SET expires=0')
  assert.deepEqual(await call('GET', 'session'), { user: null })
  await assert.rejects(call('POST', 'projects', initial), { status: 401 })
})

test('single-use invitations, role changes and optimistic saves are enforced by SQLite', async (t) => {
  const suite = fixture(t, true)
  const owner = suite.client(),
    guest = suite.client(),
    other = suite.client()
  const ownerId = await owner.register('项目负责人')
  const guestId = await guest.register('编辑者')
  const otherId = await other.register('访客')
  const { project } = await owner.call('POST', 'projects', { ...initial, history: 'private', role: 'viewer' })
  const { id } = project
  const path = 'projects/' + id
  const invitations = path + '/invites'
  const members = path + '/members'
  assert.deepEqual(project, { ...initial, role: 'owner', version: 1, id, updated: project.updated })
  assert.deepEqual(await guest.call('GET', 'projects'), { projects: [] })
  for (const suffix of ['', '/members', '/versions', '/versions/1']) {
    await assert.rejects(guest.call('GET', path + suffix), { status: 403 })
  }
  await assert.rejects(owner.call('POST', invitations, { role: 'owner' }), { status: 400 })
  const invite = await owner.call('POST', invitations, { role: 'viewer' })
  assert.match(invite.token, /^[A-Za-z0-9_-]{43}$/)
  assert.ok(!JSON.stringify(suite.db.prepare('SELECT * FROM invites').all()).includes(invite.token))
  const info = await owner.call('GET', members)
  assert.equal(info.invites.length, 1)
  assert.equal(info.invites[0].id, invite.id)
  assert.equal(info.invites[0].expires, invite.expires)
  assert.ok(info.invites[0].expires > Date.now())
  assert.deepEqual(Object.keys(info.invites[0]).sort(), ['expires', 'id', 'role'])
  await assert.rejects(owner.call('POST', 'join', invite), { status: 409 })
  const claimed = await Promise.allSettled([
    guest.call('POST', 'join', invite),
    other.call('POST', 'join', invite),
  ])
  assert.equal(claimed[0].value.project.role, 'viewer')
  assert.equal(claimed[1].reason.status, 410)
  assert.equal(suite.access.member(id, otherId), null)
  assert.equal((await owner.call('GET', members)).invites.length, 0)
  assert.deepEqual((await guest.call('GET', members)).members, [
    { id: ownerId, name: '项目负责人', role: 'owner' },
    { id: guestId, name: '编辑者', role: 'viewer' },
  ])
  const update = { ...initial, version: 1, html: '<h1>第二版</h1>' }
  await assert.rejects(guest.call('PUT', path, update), { status: 403 })
  await assert.rejects(guest.call('PATCH', members + '/' + guestId, { role: 'editor' }), { status: 403 })
  await assert.rejects(owner.call('PATCH', members + '/' + ownerId, { role: 'editor' }), { status: 403 })
  await assert.rejects(owner.call('DELETE', members + '/' + ownerId), { status: 403 })
  await owner.call('PATCH', members + '/' + guestId, { role: 'editor' })
  assert.equal(suite.access.member(id, guestId), 'editor')
  await assert.rejects(guest.call('POST', invitations, { role: 'viewer' }), { status: 403 })
  await assert.rejects(guest.call('DELETE', members + '/' + ownerId), { status: 403 })
  const writes = await Promise.allSettled([
    guest.call('PUT', path, update),
    owner.call('PUT', path, { ...update, html: 'other' }),
  ])
  assert.equal(writes[0].value.project.version, 2)
  assert.equal(writes[1].reason.status, 409)
  assert.equal(suite.records.filter((row) => row.event.type === 'revision').length, 1)
  assert.deepEqual(suite.records.at(-1), { id, event: { type: 'revision', version: 2, userId: guestId } })
  suite.open()
  assert.equal((await owner.call('GET', path)).project.html, update.html)
  assert.deepEqual(await guest.call('GET', path + '/versions/1'), initial)
  await assert.rejects(owner.call('GET', path + '/versions/3'), { status: 404 })
  const { versions } = await owner.call('GET', path + '/versions')
  assert.deepEqual(
    versions.map((row) => [row.version, row.author]),
    [
      [2, '编辑者'],
      [1, '项目负责人'],
    ],
  )
  assert.ok(versions.every((v) => !('html' in v)))
  const { projects } = await guest.call('GET', 'projects')
  assert.deepEqual(projects, [
    { id, version: 2, role: 'editor', name: initial.name, updated: versions[0].updated },
  ])
  await owner.call('PATCH', members + '/' + guestId, { role: 'viewer' })
  await assert.rejects(guest.call('PUT', path, { ...update, version: 2 }), { status: 403 })
  await owner.call('DELETE', members + '/' + guestId)
  assert.equal(suite.access.member(id, guestId), null)
  assert.deepEqual(await guest.call('GET', 'projects'), { projects: [] })
  await assert.rejects(guest.call('GET', path), { status: 403 })
})

test('expired and revoked invitations cannot be used, and invitations are scoped by project', async (t) => {
  const suite = fixture(t)
  const owner = suite.client(),
    guest = suite.client()
  await owner.register('Owner')
  await guest.register('Guest')
  const first = (await owner.call('POST', 'projects', initial)).project.id
  const second = (await owner.call('POST', 'projects', initial)).project.id
  const path = (id) => 'projects/' + id + '/invites'
  const active = await owner.call('POST', path(first), { role: 'editor' })
  const invite = (await owner.call('GET', 'projects/' + first + '/members')).invites[0]
  await assert.rejects(owner.call('DELETE', path(second) + '/' + invite.id), { status: 404 })
  await owner.call('DELETE', path(first) + '/' + invite.id)
  await assert.rejects(guest.call('POST', 'join', active), { status: 410 })
  const timeout = await owner.call('POST', path(first), { role: 'viewer' })
  suite.db.exec('UPDATE invites SET expires=0')
  await assert.rejects(guest.call('POST', 'join', timeout), { status: 410 })
  assert.deepEqual((await owner.call('GET', 'projects/' + first + '/members')).invites, [])
})

test('only valid HTML up to the exact byte limit enters version storage and failed changes roll back', async (t) => {
  const suite = fixture(t)
  const { call, register } = suite.client()
  await register('页面作者')
  for (const html of [null, {}, '', '\u0000abc', '<html>\ud800']) {
    await assert.rejects(call('POST', 'projects', { ...initial, html }), { status: 400 })
  }
  const html = '雪'.repeat(Math.floor(MAX_HTML / 3)) + 'x'.repeat(MAX_HTML % 3)
  await assert.rejects(call('POST', 'projects', { ...initial, html: html + 'x' }), { status: 413 })
  assert.deepEqual(await call('GET', 'projects'), { projects: [] })
  const { project } = await call('POST', 'projects', { ...initial, html })
  assert.ok(project.html === html)
  const path = 'projects/' + project.id
  await assert.rejects(call('PUT', path, { ...initial, version: 1, html: html + 'x' }), { status: 413 })
  assert.equal((await call('GET', path + '/versions')).versions.length, 1)
  assert.equal(await call('GET', path + '/other'), undefined)
})
