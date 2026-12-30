import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { fakeD1, fakeR2 } from './hosted-harness.mjs'
import { hostedLive } from '../server/hosted-live.mjs'

const source = '\ufeff<h1>Hi!</h1>\r\n'
async function start(t) {
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  sql.exec(`
   CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT,version INTEGER,clock INTEGER,saved_clock INTEGER,draft_key TEXT,updated INTEGER,member_epoch INTEGER);
   CREATE TABLE members(project_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(project_id,user_id));
   CREATE TABLE versions(project_id TEXT,version INTEGER,name TEXT,object_key TEXT,author_id TEXT,updated INTEGER,PRIMARY KEY(project_id,version));
   INSERT INTO projects VALUES ('sample','礼盒',1,0,0,'first',0,0);
   INSERT INTO members VALUES ('sample','A','owner'),('sample','B','editor'),('sample','C','viewer');
   INSERT INTO versions VALUES ('sample',1,'礼盒','first','A',0);
  `)
  sql.exec(readFileSync(new URL('../drizzle/0001_live.sql', import.meta.url), 'utf8'))
  const db = fakeD1(sql),
    bucket = fakeR2()
  await bucket.put('first', source)
  const roles = { A: 'owner', B: 'editor', C: 'viewer' }
  const clients = { A: 'A:' + crypto.randomUUID(), B: 'B:' + crypto.randomUUID() }
  function send(id, action, body) {
    return hostedLive({
      db,
      bucket,
      user: { id },
      role: roles[id],
      body,
      parts: action ? ['projects', 'sample', 'live', action] : ['projects', 'sample', 'live'],
      method: action ? 'POST' : 'GET',
    })
  }
  const push = (id, clock, ...changes) =>
    send(id, 'changes', { clock, updates: changes.map((part) => ({ clientID: clients[id], changes: part })) })
  const save = (id, clock, version) => send(id, 'save', { clock, version, name: '保存版本' })
  return { send, push, save, db, bucket, sql }
}

test('D1 CAS retries competing writers, deduplicates retries and stores versions atomically', async (t) => {
  const { send, push, save, bucket, sql } = await start(t)
  assert.deepEqual(await send('A'), { clock: 0, savedClock: 0, version: 1, name: '礼盒', html: source })
  const first = [[0, '甲'], source.length]
  const second = [source.length, [0, '乙']]
  const results = await Promise.all([push('A', 0, first), push('B', 0, second)])
  assert.deepEqual(results.map((r) => r.clock).sort(), [1, 2])
  assert.equal((await send('C')).html, '甲' + source + '乙')
  assert.deepEqual((await push('A', 0, first)).updates, (await push('C', 0)).updates)
  const state = await send('C')
  assert.equal(state.clock, 2)
  assert.equal(state.savedClock, 0)
  assert.equal((await bucket.list()).objects.length, 2)
  await assert.rejects(save('B', 1, 1), { status: 409 })
  const saved = await Promise.allSettled([save('A', 2, 1), save('B', 2, 1)])
  assert.equal(saved.filter((s) => s.status === 'fulfilled').length, 1)
  assert.equal(saved.find((s) => s.status === 'rejected').reason.status, 409)
  const version = sql.prepare('SELECT * FROM versions WHERE version=2').get()
  assert.equal(await (await bucket.get(version.object_key)).text(), state.html)
  assert.deepEqual(await send('A'), { ...state, savedClock: 2, version: 2, name: '保存版本' })
  await push('A', 2, [[0, '前'], state.html.length], [state.html.length + 1, [0, '后']])
  const partial = await push('C', 3)
  assert.equal(partial.clock, 4)
  assert.deepEqual(
    partial.updates.map((u) => u.changes),
    [[state.html.length + 1, [0, '后']]],
  )
  assert.equal(await (await bucket.get(version.object_key)).text(), state.html)
  assert.equal(await (await bucket.get('first')).text(), source)
})

test('large change payloads are read from R2 and access is checked again after asynchronous work', async (t) => {
  const { send, push, save, bucket, sql } = await start(t)
  const large = '雪'.repeat(750000)
  const changes = [[source.length, large]]
  await push('B', 0, changes)
  const log = sql.prepare('SELECT object_key,payload FROM live_batches').get()
  assert.equal(log.payload, null)
  assert.ok((await bucket.get(log.object_key)).size > 2 * 1024 * 1024)
  assert.ok((await push('C', 0)).updates[0].changes[0][1] === large)
  await assert.rejects(push('C', 1, [large.length]), { status: 403 })
  await assert.rejects(save('C', 1, 1), { status: 403 })
  const put = bucket.put
  bucket.put = async (...args) => {
    const result = await put(...args)
    sql.exec(
      "UPDATE members SET role='viewer' WHERE user_id='B';UPDATE projects SET member_epoch=member_epoch+1",
    )
    return result
  }
  await assert.rejects(push('B', 1, [[0, '拒绝'], large.length]), { status: 403 })
  assert.equal((await send('A')).clock, 1)
  assert.equal((await bucket.list()).objects.length, 3)
  sql.exec("DELETE FROM members WHERE user_id='B'")
  await assert.rejects(send('B'), { status: 403 })
  await assert.rejects(save('B', 1, 1), { status: 403 })
})

test('D1 batch rollback preserves the previous head when insertion of the log fails', async (t) => {
  const { send, push, sql } = await start(t)
  sql.exec(
    "CREATE TRIGGER stop_insert BEFORE INSERT ON live_batches BEGIN SELECT RAISE(ABORT,'no space'); END",
  )
  await assert.rejects(push('A', 0, [source.length, [0, '新增']]), /no space/)
  const current = await send('A')
  assert.equal(current.clock, 0)
  assert.equal(current.html, source)
})
