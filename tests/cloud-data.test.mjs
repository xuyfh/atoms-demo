import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createData } from '../server/cloud-data.mjs'

function setup(t, path = ':memory:') {
  const db = new DatabaseSync(path)
  t.after(() => db.close())
  db.exec(
    "CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY); INSERT OR IGNORE INTO projects VALUES ('a'),('b');",
  )
  const notifications = []
  const route = createData(db, { broadcast: (id, payload) => notifications.push({ id, ...payload }) })
  const request =
    (role = 'owner', project = 'a') =>
    (method, suffix = '', body) =>
      route({
        parts: ['projects', project, 'data', ...(suffix ? suffix.split('/') : [])],
        method,
        body,
        role,
        user: role ? { id: role, name: role } : null,
      })
  return { request, notifications, route }
}

test('project data persists on disk and only broadcasts committed writes', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'forma-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'data.sqlite')
  const { request, notifications, route } = setup(t, path)
  assert.equal(route({ parts: ['projects', 'a', 'versions'] }), undefined)
  const owner = request()
  const { collection } = owner('POST', '', { name: ' 奖品 ' })
  const { id } = collection
  assert.equal(collection.name, '奖品')
  const value = JSON.parse('{"name":"小熊","__proto__":123,"colors":["红","蓝"],"available":false}')
  const { record } = request('editor')('POST', id, { value, author: 'owner' })
  assert.equal(record.author, 'editor')
  const fromDisk = setup(t, path).request('viewer')
  assert.deepEqual(fromDisk('GET', id).records, [record])
  assert.deepEqual(fromDisk('GET', id + '/' + record.id).record.value, value)
  assert.equal(fromDisk('GET').collections[0].count, 1)
  assert.throws(() => owner('POST', '', { name: '奖品' }), { status: 409 })
  assert.deepEqual(notifications, [
    { id: 'a', type: 'data' },
    { id: 'a', type: 'data' },
  ])
})

test('project membership, collection ownership and record scope are enforced server-side', (t) => {
  const { request } = setup(t)
  const owner = request(),
    viewer = request('viewer'),
    other = request('owner', 'b')
  const { id } = owner('POST', '', { name: 'Private' }).collection
  const { id: otherId } = other('POST', '', { name: 'Private' }).collection
  const { record } = owner('POST', id, { value: { user: 'client' } })
  assert.throws(() => request(null)('GET'), { status: 401 })
  assert.throws(() => request('stranger')('GET'), { status: 403 })
  assert.throws(() => other('GET', id), { status: 404 })
  assert.throws(() => other('GET', otherId + '/' + record.id), { status: 404 })
  assert.throws(() => other('PATCH', id + '/' + record.id, { value: {}, version: 1 }), { status: 404 })
  assert.throws(() => other('DELETE', id, { version: 2 }), { status: 404 })
  assert.throws(() => request('editor')('DELETE', id, { version: 2 }), { status: 403 })
  for (const [method, path] of [
    ['POST', ''],
    ['POST', id],
    ['PATCH', id],
    ['PATCH', id + '/' + record.id],
    ['DELETE', id + '/' + record.id],
  ]) {
    assert.throws(() => viewer(method, path, { version: 1, name: 'new', value: {} }), { status: 403 })
  }
  assert.equal(viewer('POST', id + '/query', { q: 'CLIENT' }).records.length, 1)
  assert.equal(owner('GET', id).records.length, 1)
  assert.equal(other('GET', otherId).records.length, 0)
})

test('conflicting writes and stale collection deletes cannot silently drop data', (t) => {
  const { request, notifications } = setup(t)
  const owner = request(),
    editor = request('editor')
  const { id } = owner('POST', '', { name: 'v1' }).collection
  const { record } = editor('POST', id, { value: { n: 1 } })
  const path = id + '/' + record.id
  owner('PATCH', path, { version: record.version, value: { n: 2 } })
  assert.throws(() => editor('PATCH', path, { version: record.version, value: { n: 3 } }), { status: 409 })
  assert.throws(() => editor('DELETE', path, { version: 1 }), { status: 409 })
  assert.throws(() => owner('DELETE', id, { version: 2 }), { status: 409 })
  assert.equal(editor('GET', path).record.value.n, 2)
  assert.equal(owner('GET', id).collection.version, 3)
  assert.equal(notifications.length, 3)
  const { collection } = editor('PATCH', id, { version: 3, name: 'v2' })
  assert.equal(collection.name, 'v2')
  assert.equal(collection.version, 4)
  editor('DELETE', path, { version: 2 })
  assert.equal(owner('GET', id).collection.count, 0)
  owner('DELETE', id, { version: 5 })
  assert.equal(editor('GET').collections.length, 0)
  assert.throws(() => editor('POST', id, { value: {} }), { status: 404 })
})

test('record filters are literal with stable cursor pagination under concurrent inserts', (t) => {
  const { request } = setup(t)
  const owner = request(),
    viewer = request('viewer')
  const { id } = owner('POST', '', { name: 'Scores' }).collection
  for (let n = 0; n < 32; n++) owner('POST', id, { value: { n, tag: n > 1 ? '100%_新' : '-' } })
  const first = viewer('POST', id + '/query', { q: '%_' })
  assert.equal(first.records.length, 25)
  assert.equal(first.records[0].value.n, 31)
  owner('POST', id, { value: { tag: '100%_新' } })
  const next = viewer('POST', id + '/query', { q: '%_', cursor: first.more })
  assert.deepEqual(
    next.records.map((r) => r.value.n),
    [6, 5, 4, 3, 2],
  )
  assert.equal(next.more, null)
  assert.equal(viewer('POST', id + '/query', { q: "' OR 1=1 --" }).records.length, 0)
  assert.equal(viewer('POST', id + '/query', { q: '新' }).records.length, 25)
})

test('malformed JSON fields, invalid versions and oversized records leave prior state intact', (t) => {
  const { request, notifications } = setup(t)
  const owner = request()
  for (const name of ['', '  ', 'bad\nname', 'x'.repeat(65), null, 5]) {
    assert.throws(() => owner('POST', '', { name }), { status: 400 })
  }
  const { id } = owner('POST', '', { name: 'ok' }).collection
  assert.throws(() => owner('POST', '', { name: 'OK' }), { status: 409 })
  for (const value of [null, 3, [], [{}], { value: Infinity }]) {
    assert.throws(() => owner('POST', id, { value }), { status: 400 })
  }
  assert.throws(() => owner('POST', id, { value: { large: '中'.repeat(22500) } }), { status: 413 })
  assert.throws(() => owner('DELETE', id, {}), { status: 400 })
  assert.throws(() => owner('POST', id + '/query', { cursor: -1 }), { status: 400 })
  assert.throws(() => owner('POST', id + '/query', { q: 2 }), { status: 400 })
  assert.equal(owner('GET', id).collection.version, 1)
  assert.equal(notifications.length, 1)
})
