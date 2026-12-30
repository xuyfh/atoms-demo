import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { hostedData } from '../server/hosted-data.mjs'
import { fakeD1 } from './hosted-harness.mjs'

function setup(t) {
  const source = new DatabaseSync(':memory:')
  t.after(() => source.close())
  source.exec(`
    CREATE TABLE projects(id TEXT PRIMARY KEY, data_epoch INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE members(project_id TEXT,user_id TEXT,role TEXT);
    INSERT INTO projects(id) VALUES ('a'),('b');
    INSERT INTO members VALUES ('a','a-owner','owner'),('a','a-editor','editor'),('a','a-viewer','viewer'),('b','b-owner','owner');
  `)
  const db = fakeD1(source)
  const sql = readFileSync(new URL('../drizzle/0002_collections.sql', import.meta.url), 'utf8')
  for (const statement of sql.split('--> statement-breakpoint')) source.prepare(statement.trim()).run()
  const request =
    (role = 'owner', project = 'a') =>
    (method, suffix = '', body) =>
      hostedData({
        db,
        user: { id: project + '-' + role, name: role },
        role,
        method,
        body,
        parts: ['projects', project, 'data', ...(suffix ? suffix.split('/') : [])],
      })
  const epoch = (project = 'a') =>
    source.prepare('SELECT data_epoch FROM projects WHERE id=?').get(project).data_epoch
  return { source, db, request, epoch }
}

test('D1 batches increment the project counter once per committed mutation, with concurrent revision checks', async (t) => {
  const { request, epoch } = setup(t)
  const owner = request(),
    editor = request('editor'),
    viewer = request('viewer')
  const { collection } = await owner('POST', '', { name: 'Gifts' })
  const { id } = collection
  await assert.rejects(editor('POST', '', { name: 'gifts' }), { status: 409 })
  const { record } = await editor('POST', id, { value: { name: '红袜子' } })
  const row = id + '/' + record.id
  assert.equal(epoch(), 2)
  const saves = await Promise.allSettled([
    owner('PATCH', row, { version: 1, value: { name: '星星' } }),
    editor('PATCH', row, { version: 1, value: { name: '月亮' } }),
  ])
  const rejected = saves.filter((x) => x.status === 'rejected')
  assert.equal(rejected.length, 1)
  assert.equal(rejected[0].reason.status, 409)
  const saved = saves.find((x) => x.status === 'fulfilled').value.record
  assert.equal(saved.version, 2)
  assert.deepEqual((await viewer('GET', row)).record, saved)
  assert.deepEqual((await viewer('POST', id + '/query', { q: saved.value.name })).records, [saved])
  const { collection: current } = await viewer('GET', id)
  assert.equal(current.version, 3)
  assert.equal(current.count, 1)
  await assert.rejects(owner('DELETE', id, { version: 2 }), { status: 409 })
  await assert.rejects(owner('DELETE', row, { version: 1 }), { status: 409 })
  assert.equal(epoch(), 3)
  const renamed = await editor('PATCH', id, { version: 3, name: '礼物' })
  assert.equal(renamed.collection.name, '礼物')
  await editor('DELETE', row, { version: 2 })
  const { collections } = await owner('GET')
  assert.equal(collections[0].count, 0)
  await owner('DELETE', id, { version: 5 })
  assert.equal(epoch(), 6)
  assert.equal(epoch('b'), 0)
  assert.deepEqual(await viewer('GET'), { collections: [] })
})

test('D1 rechecks roles in the same batch and isolates other projects despite a stale access lookup', async (t) => {
  const { request, source, epoch } = setup(t)
  const owner = request(),
    editor = request('editor'),
    other = request('owner', 'b')
  const { id } = (await owner('POST', '', { name: 'Work' })).collection
  const { record } = await editor('POST', id, { value: { secret: 'red' } })
  const row = id + '/' + record.id
  await assert.rejects(other('GET', row), { status: 404 })
  await assert.rejects(other('POST', id, { value: { secret: 'blue' } }), { status: 404 })
  await assert.rejects(other('DELETE', row, { version: 1 }), { status: 404 })
  source.exec("UPDATE members SET role='viewer' WHERE user_id='a-editor'")
  await assert.rejects(editor('PATCH', row, { version: 1, value: { secret: 'blue' } }), { status: 403 })
  await assert.rejects(editor('POST', id, { value: {} }), { status: 403 })
  await assert.rejects(editor('POST', '', { name: 'Forbidden' }), { status: 403 })
  source.exec("DELETE FROM members WHERE user_id='a-editor'")
  await assert.rejects(editor('GET'), { status: 403 })
  await assert.rejects(editor('GET', id), { status: 403 })
  assert.deepEqual((await owner('GET', row)).record, record)
  source.exec("UPDATE members SET role='editor' WHERE user_id='a-owner'")
  await assert.rejects(owner('DELETE', id, { version: 2 }), { status: 403 })
  assert.equal(epoch('b'), 0)
  assert.equal(epoch(), 2)
})

test('D1 rolls back both counters when record insertion fails partway through the batch', async (t) => {
  const { request, source, epoch } = setup(t)
  const owner = request()
  const { id } = (await owner('POST', '', { name: 'quiz' })).collection
  source.exec(
    "CREATE TRIGGER fail_insert BEFORE INSERT ON data_records BEGIN SELECT RAISE(ABORT, 'test failure'); END;",
  )
  await assert.rejects(owner('POST', id, { value: { n: 1 } }), /test failure/)
  assert.equal(epoch(), 1)
  const { collection } = await owner('GET', id)
  assert.equal(collection.version, 1)
  assert.equal(collection.count, 0)
})
