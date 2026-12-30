import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ChangeSet, EditorState } from '@codemirror/state'
import { collab, getSyncedVersion, receiveUpdates, sendableUpdates } from '@codemirror/collab'
import { createAccess } from '../server/cloud-access.mjs'
import { createLive } from '../server/cloud-live.mjs'
import { MAX_HTML } from '../src/limits.mjs'

const source = '<h1>冬季 🎁</h1>\r\n<p>开始</p>'

async function fixture(t, html = source) {
  const root = mkdtempSync(join(tmpdir(), 'forma-live-'))
  let db, access, live
  const events = []
  const broadcast = (id, event) => events.push({ id, event })
  function open() {
    db?.close()
    db = new DatabaseSync(join(root, 'team.sqlite'))
    access = createAccess(db, { broadcast, secure: false })
    live = createLive(db, {
      broadcast,
      readRevision: (id, v) =>
        db.prepare('SELECT name,html FROM versions WHERE project_id=? AND version=?').get(id, v),
    })
  }
  open()
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })

  const owner = { id: randomUUID(), name: 'Owner' }
  const guest = { id: randomUUID(), name: 'Editor' }
  const reader = { id: randomUUID(), name: 'Viewer' }
  // Authenticate separately in cloud-access.test. Only seed actor identities here.
  for (const { id, name } of [owner, guest, reader])
    db.prepare(
      'INSERT INTO users (id,name,login,salt,password_hash) VALUES (?,?,?,randomblob(16),randomblob(32))',
    ).run(id, name, name.toLowerCase())
  function request(user, method, path, body) {
    return access.route({ method, parts: path.split('/'), user, body })
  }
  const { project } = await request(owner, 'POST', 'projects', { name: '雪夜', html })
  const id = project.id
  const path = 'projects/' + id
  for (const [user, role] of [
    [guest, 'editor'],
    [reader, 'viewer'],
  ]) {
    const invite = await request(owner, 'POST', path + '/invites', { role })
    await request(user, 'POST', 'join', invite)
  }
  events.length = 0
  function call(user, action = '', body) {
    return live({
      method: action ? 'POST' : 'GET',
      parts: (path + '/live' + (action ? '/' + action : '')).split('/'),
      body,
      user,
      role: access.member(id, user.id),
    })
  }
  return { owner, guest, reader, call, path, id, request, events, open }
}

function editor(user, call) {
  const { html, clock } = call(user)
  const clientID = user.id + ':' + randomUUID()
  let state = EditorState.create({
    doc: html,
    extensions: [EditorState.lineSeparator.of('\n'), collab({ startVersion: clock, clientID })],
  })
  function change(spec) {
    state = state.update({ changes: spec }).state
  }
  function submit() {
    return {
      clock: getSyncedVersion(state),
      updates: sendableUpdates(state).map(({ clientID, changes }) => ({
        clientID,
        changes: changes.toJSON(),
      })),
    }
  }
  function sync() {
    const response = call(user, 'changes', submit())
    state = receiveUpdates(
      state,
      response.updates.map(({ clientID, changes }) => ({ clientID, changes: ChangeSet.fromJSON(changes) })),
    ).state
    assert.equal(getSyncedVersion(state), response.clock)
    return response
  }
  return { change, submit, sync, text: () => state.doc.toString(), clientID }
}

test('two CodeMirror editors converge after concurrent operations, retries and an authority restart', async (t) => {
  const { call, owner, guest, reader, events, open, path, request, id } = await fixture(t)
  const a = editor(owner, call),
    b = editor(guest, call)
  assert.equal(a.text(), source)
  assert.equal(b.text(), source)
  const at = source.indexOf('冬季')
  a.change({ from: at, insert: '红色' })
  b.change({ from: at, insert: '白色' })
  a.sync()
  const dropped = b.submit()
  const response = call(guest, 'changes', dropped)
  assert.equal(response.clock, 2)
  assert.equal(response.updates.length, 2)
  assert.deepEqual(call(guest, 'changes', dropped), response)
  assert.equal(events.length, 2)
  open()
  b.change({ from: b.text().length, insert: '\n🎄' })
  b.sync()
  a.sync()
  assert.equal(a.text(), b.text())
  assert.equal(a.text(), source.replace('冬季', '红色白色冬季') + '\n🎄')
  assert.deepEqual(call(reader), { html: a.text(), clock: 3, savedClock: 0, name: '雪夜', version: 1 })
  assert.deepEqual(events.at(-1), { id, event: { type: 'changes', clock: 3 } })
  assert.equal((await request(owner, 'GET', path)).project.html, source)
  await assert.rejects(request(owner, 'PUT', path, { name: '绕过协作', version: 1, html: 'x' }), {
    status: 409,
  })
  for (const body of [
    { clock: 2, version: 1 },
    { clock: 3, version: 2 },
  ])
    assert.throws(() => call(guest, 'save', { ...body, name: '测试' }), { status: 409 })
  assert.deepEqual(call(guest, 'save', { clock: 3, version: 1, name: ' 冬日团队 ' }), {
    version: 2,
    name: '冬日团队',
    savedClock: 3,
  })
  assert.deepEqual(events.at(-1), { id, event: { type: 'revision', version: 2, userId: guest.id } })
  assert.equal((await request(owner, 'GET', path + '/versions/1')).html, source)
  assert.equal((await request(owner, 'GET', path + '/versions/2')).html, a.text())
  assert.equal((await request(owner, 'GET', path + '/versions')).versions[0].author, guest.name)
  open()
  assert.deepEqual(call(reader, 'changes', { clock: 3, updates: [] }), {
    updates: [],
    clock: 3,
    version: 2,
    savedClock: 3,
    name: '冬日团队',
  })
  const end = a.text().length
  for (const client of [a, b]) client.change({ from: end - 2, to: end })
  a.sync()
  b.sync()
  a.sync()
  assert.equal(a.text(), b.text())
  assert.equal(a.text(), call(owner).html)
  assert.equal(call(reader).clock, 5)
  assert.equal(call(owner).savedClock, 3)
})

test('viewers can pull but cannot edit, impersonate peers or save; removed members lose access', async (t) => {
  const { call, owner, guest, reader, events, request, path } = await fixture(t)
  const a = editor(owner, call)
  a.change({ from: 0, insert: '☆' })
  a.sync()
  assert.equal(call(reader, 'changes', { clock: 0, updates: [] }).updates.length, 1)
  a.change({ from: 0, insert: '●' })
  assert.throws(() => call(guest, 'changes', a.submit()), { status: 403 })
  assert.throws(() => call(reader, 'changes', a.submit()), { status: 403 })
  assert.throws(() => call(reader, 'save', { clock: 1, version: 1, name: '未授权' }), { status: 403 })
  assert.equal(events.length, 1)
  await request(owner, 'DELETE', path + '/members/' + reader.id)
  assert.throws(() => call(reader), { status: 403 })
  assert.throws(() => call(reader, 'changes', { clock: 1, updates: [] }), { status: 403 })
  assert.equal(call(guest).html, '☆' + source)
})

test('bad operation envelopes, broken Unicode, impossible lengths and clocks never move the live head', async (t) => {
  const { call, owner, events } = await fixture(t)
  const { clientID } = editor(owner, call)
  const push = (changes, clock = 0) => call(owner, 'changes', { clock, updates: [{ changes, clientID }] })
  const n = source.length
  for (const changes of [
    undefined,
    'text',
    [0, n],
    [n + 1],
    [-1, n + 1],
    [[1.5, '😀'], n - 1.5],
    [[0, 42], n],
    [[0, '\ud800'], n],
    [[0, '\0'], n],
    [[0, 'a\nb'], n],
    [n - 1],
    [[0], n],
    [source.indexOf('🎁') + 1, [0, 'x'], n - source.indexOf('🎁') - 1],
  ])
    assert.throws(() => push(changes), { status: 400 })
  assert.throws(() => push([n], 1), { status: 409 })
  assert.throws(() => push([n], -1), { status: 400 })
  assert.throws(
    () =>
      call(owner, 'changes', {
        clock: 0,
        updates: [
          { changes: [n], clientID },
          { changes: [1], clientID },
        ],
      }),
    { status: 400 },
  )
  assert.deepEqual(events, [])
  assert.equal(call(owner).html, source)
  push([[n]])
  assert.equal(call(owner).html, '')
  assert.throws(() => call(owner, 'save', { clock: 1, version: 1, name: '空文稿' }), { status: 400 })
  assert.equal(call(owner).savedClock, 0)
  push([[0, '恢复文稿']], 1)
  assert.equal(call(owner).html, '恢复文稿')
})

test('a multi-operation batch that exceeds the UTF-8 byte limit rolls back completely', async (t) => {
  const { call, owner, events } = await fixture(t, 'x'.repeat(MAX_HTML - 3))
  const { clientID } = editor(owner, call)
  const valid = { clientID, changes: [[0, '雪'], MAX_HTML - 3] }
  const oversize = { clientID, changes: [[0, 'a'], MAX_HTML - 2] }
  assert.throws(() => call(owner, 'changes', { clock: 0, updates: [valid, oversize] }), { status: 413 })
  assert.equal(call(owner).clock, 0)
  assert.equal(events.length, 0)
  assert.equal(call(owner, 'changes', { clock: 0, updates: [valid] }).clock, 1)
  assert.equal(Buffer.byteLength(call(owner).html), MAX_HTML)
})
