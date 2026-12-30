import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { ChangeSet } from '@codemirror/state'
import { hostedApi } from '../server/hosted.mjs'
import { fakeD1, fakeR2 } from './hosted-harness.mjs'

const origin = 'https://studio.example'
const source = { name: '礼物', html: '\ufeff<!doctype html>\r\n<h1>抽奖 🎁</h1>' }

// Drive the Sites request boundary with the deployment migrations. Only the
// platform's identity headers and storage bindings are supplied by this fixture.
function setup(t) {
  const sqlite = new DatabaseSync(':memory:')
  t.after(() => sqlite.close())
  const dir = new URL('../drizzle/', import.meta.url)
  for (const name of readdirSync(dir)
    .filter((n) => n.endsWith('.sql'))
    .sort()) {
    for (const sql of readFileSync(new URL(name, dir), 'utf8').split('--> statement-breakpoint')) {
      if (sql.trim()) sqlite.prepare(sql).run()
    }
  }
  const env = { DB: fakeD1(sqlite), BUCKET: fakeR2() }
  function person(key, name) {
    const identity = key
      ? {
          'oai-authenticated-user-id': 'platform-id-' + key,
          'oai-authenticated-user-email': key + '@example.org',
          'oai-authenticated-user-full-name': encodeURIComponent(name),
          'oai-authenticated-user-full-name-encoding': 'percent-encoded-utf-8',
        }
      : {}
    return async (method, path, body = {}, status = 200, overrides = {}) => {
      const headers = { ...identity, origin, 'content-type': 'application/json', ...overrides }
      const request = new Request(origin + '/api/cloud/' + path, {
        headers,
        method,
        body: method === 'GET' ? undefined : JSON.stringify(body),
      })
      const response = await hostedApi(request, env)
      assert.match(response.headers.get('cache-control'), /no-store/)
      const result = await response.json()
      const allowed = Array.isArray(status) ? status : [status]
      assert.ok(
        allowed.includes(response.status),
        method + ' ' + path + ' → ' + response.status + ' ' + (result.error || ''),
      )
      if (!response.ok) assert.deepEqual(Object.keys(result), ['error'])
      return result
    }
  }
  return {
    owner: person('owner', '陈冬'),
    editor: person('editor', 'Mina'),
    viewer: person('viewer', '小雪'),
    anonymous: person(),
  }
}

test('Sites sessions use platform identity and enforce authentication, origin and JSON controls', async (t) => {
  const { owner, anonymous } = setup(t)
  const session = await anonymous('GET', 'session')
  assert.deepEqual(session, { user: null, transport: 'pulse', identity: 'chatgpt' })
  assert.equal(
    (await anonymous('GET', 'session', {}, 200, { 'oai-authenticated-user-id': 'incomplete' })).user,
    null,
  )
  const { user } = await owner('GET', 'session')
  assert.equal(user.name, '陈冬')
  assert.doesNotMatch(JSON.stringify(user), /platform-id|@example/)
  assert.deepEqual((await owner('GET', 'session')).user, user)
  await anonymous('GET', 'projects', {}, 401)
  await anonymous('POST', 'projects', source, 401)
  await owner('POST', 'projects', source, 403, { origin: 'https://other.example' })
  await owner('POST', 'projects', source, 415, { 'content-type': 'text/plain' })
  await owner('POST', 'projects', [], 400)
  assert.deepEqual(await owner('GET', 'projects'), { projects: [] })
})

test('Sites rejects malformed invitation payloads without consuming the link', async (t) => {
  const { owner, editor } = setup(t)
  const { project } = await owner('POST', 'projects', source)
  const { token } = await owner('POST', 'projects/' + project.id + '/invites', { role: 'editor' })
  await editor('POST', 'join', { token: [token] }, 400)
  assert.equal((await editor('POST', 'join', { token })).project.role, 'editor')
})

test('Sites invitations are single-use, revocable and grant only the role assigned by the owner', async (t) => {
  const { owner, editor, viewer, anonymous } = setup(t)
  const { project } = await owner('POST', 'projects', source)
  const base = 'projects/' + project.id
  const invitations = base + '/invites'
  const members = base + '/members'
  const { user } = await owner('GET', 'session')
  await owner('DELETE', members + '/' + user.id, {}, 403)
  await owner('POST', invitations, { role: 'owner' }, 400)
  const revoked = await owner('POST', invitations, { role: 'editor' })
  await owner('DELETE', invitations + '/' + revoked.id)
  await viewer('POST', 'join', { token: revoked.token }, 410)
  const { id, token, expires } = await owner('POST', invitations, { role: 'viewer' })
  assert.deepEqual((await owner('GET', members)).invites, [{ id, role: 'viewer', expires }])
  await anonymous('POST', 'join', { token }, 401)
  await owner('POST', 'join', { token }, 409)
  const applicants = [editor, viewer]
  const results = await Promise.all(
    applicants.map((person) => person('POST', 'join', { token, role: 'owner' }, [200, 410])),
  )
  assert.equal(results.filter((r) => r.project).length, 1)
  const winner = results.findIndex((r) => r.project)
  assert.equal(results[winner].project.role, 'viewer')
  assert.equal((await owner('GET', members)).members.length, 2)
  assert.deepEqual((await owner('GET', members)).invites, [])
  await applicants[1 - winner]('POST', 'join', { token }, 410)
  await applicants[1 - winner]('GET', base, {}, 403)
  await applicants[winner]('POST', invitations, { role: 'viewer' }, 403)
})

test('Sites project lifecycle isolates private drafts and data, publishes pinned revisions and revokes access', async (t) => {
  const { owner, editor, viewer, anonymous } = setup(t)
  const { project } = await owner('POST', 'projects', source)
  const base = 'projects/' + project.id
  const live = base + '/live'
  const publicPath = 'live/' + project.id
  const release = base + '/domains/publication'
  const pulse = base + '/pulse'
  const data = base + '/data'
  const members = base + '/members'
  const version = base + '/versions'
  assert.equal(project.role, 'owner')
  assert.deepEqual((await owner('GET', 'projects')).projects, [project])
  await anonymous('GET', publicPath, {}, 404)
  await viewer('GET', live, {}, 403)
  const before = await owner('POST', pulse)
  const join = async (person, role) => {
    const { token } = await owner('POST', base + '/invites', { role })
    const previous = await owner('POST', pulse)
    assert.equal((await person('POST', 'join', { token })).project.role, role)
    const current = await person('POST', pulse)
    assert.ok(current.members > previous.members)
    return (await person('GET', 'session')).user.id
  }
  const editorId = await join(editor, 'editor')
  const viewerId = await join(viewer, 'viewer')
  const joined = await owner('POST', pulse)
  assert.ok(joined.members > before.members)
  assert.deepEqual(joined.online, [...before.online, editorId, viewerId].sort())
  const pending = await owner('POST', base + '/invites', { role: 'editor' })
  assert.deepEqual((await viewer('GET', members)).invites, [])
  assert.deepEqual((await editor('GET', members)).invites, [])
  await owner('DELETE', base + '/invites/' + pending.id)
  const { collection } = await editor('POST', data, { name: '心愿单' })
  const table = data + '/' + collection.id
  const { record } = await editor('POST', table, { value: { wish: '仅团队可见' } })
  const row = table + '/' + record.id
  assert.deepEqual((await viewer('GET', row)).record, record)
  await viewer('POST', table, { value: {} }, 403)
  await editor('DELETE', table, { version: 2 }, 403)
  const session = editorId + ':' + crypto.randomUUID()
  const modify = async (html, insert, clock) => {
    const changes = ChangeSet.of({ from: html.length, insert }, html.length).toJSON()
    const { updates } = await editor('POST', live + '/changes', {
      clock,
      updates: [{ changes, clientID: session }],
    })
    assert.deepEqual(updates, [{ changes, clientID: session }])
    return html + insert
  }
  const draft = await owner('GET', live)
  assert.deepEqual(draft, { ...source, clock: 0, savedClock: 0, version: 1 })
  const html = await modify(draft.html, '<p>雪花</p>', 0)
  assert.equal((await viewer('GET', live)).html, html)
  assert.deepEqual(await viewer('GET', version + '/1'), source)
  const save = { version: 1, clock: 1, name: '节日礼物' }
  await viewer('POST', live + '/save', save, 403)
  assert.deepEqual(await editor('POST', live + '/save', save), { version: 2, savedClock: 1, name: save.name })
  const history = await viewer('GET', version)
  assert.deepEqual(
    history.versions.map((v) => [v.version, v.author]),
    [
      [2, 'Mina'],
      [1, '陈冬'],
    ],
  )
  await editor('PUT', release, { version: 2 }, 403)
  await owner('PUT', release, { version: 3 }, 404)
  await owner('PUT', release, { version: 2 })
  const privateHtml = await modify(html, '<p>未发布的草稿</p>', 1)
  assert.equal((await owner('GET', live)).html, privateHtml)
  await editor('POST', live + '/save', { version: 2, clock: 2, name: '内部版本' })
  assert.deepEqual(await anonymous('GET', publicPath), { html, name: save.name })
  for (const path of [base, live, row, version + '/3', members]) {
    await anonymous('GET', path, {}, 401)
  }
  const state = await owner('POST', pulse)
  assert.ok(state.data > joined.data && state.domains > joined.domains)
  assert.equal(state.clock, 2)
  assert.equal(state.version, 3)
  await owner('PATCH', members + '/' + editorId, { role: 'viewer' })
  assert.equal((await editor('POST', pulse)).role, 'viewer')
  await editor('POST', live + '/save', { version: 3, clock: 2, name: '拒绝' }, 403)
  await editor('PATCH', row, { value: {}, version: 1 }, 403)
  await owner('DELETE', members + '/' + editorId)
  assert.deepEqual((await editor('GET', 'projects')).projects, [])
  for (const path of [base, live, row, version, members]) await editor('GET', path, {}, 403)
  await editor('POST', pulse, {}, 403)
  assert.deepEqual(await editor('GET', publicPath), { html, name: save.name })
  await viewer('DELETE', release, {}, 403)
  await owner('DELETE', release)
  await anonymous('GET', publicPath, {}, 404)
  assert.equal((await viewer('GET', live)).html, privateHtml)
})
