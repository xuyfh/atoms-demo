import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { createCloud } from '../server/cloud.mjs'

async function fixture(t, opts = {}) {
  let service
  const server = createServer(async (req, res) => {
    if (!(await service.handle(req, res))) res.end(JSON.stringify({ static: req.url }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const origin = opts.origin || 'http://127.0.0.1:' + port
  const host = new URL(origin).host
  function start() {
    service?.close()
    service = createCloud({ filename: ':memory:', origin, ...opts })
  }
  t.after(() => {
    service?.close()
    server.close()
    server.closeAllConnections()
  })
  start()
  function open(path, method, headers, body) {
    const req = request({ host: '127.0.0.1', port, path, method, headers })
    const response = once(req, 'response').then(([res]) => res)
    if (body !== undefined) req.setHeader('Content-Length', Buffer.byteLength(body))
    req.end(body)
    return response
  }
  function client() {
    let cookie = ''
    async function send(path, method = 'GET', payload, status = 200, headers = {}) {
      const res = await open(
        path[0] === '/' ? path : '/api/cloud/' + path,
        method,
        {
          Host: host,
          Cookie: cookie,
          ...(method !== 'GET' ? { Origin: origin, 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        method === 'GET' ? undefined : typeof payload === 'string' ? payload : JSON.stringify(payload ?? {}),
      )
      let text = ''
      for await (const chunk of res) text += chunk
      assert.equal(res.statusCode, status, method + ' ' + path + ' ' + text.slice(0, 200))
      const session = res.headers['set-cookie']?.[0]
      if (session) cookie = session.split(';')[0]
      if (!text) return res.headers
      const result = JSON.parse(text)
      if (status >= 400) assert.equal(typeof result.error, 'string')
      return result
    }
    async function events(id) {
      const res = await open('/api/cloud/projects/' + id + '/events', 'GET', { Host: host, Cookie: cookie })
      assert.equal(res.statusCode, 200)
      assert.match(res.headers['content-type'], /^text\/event-stream/)
      res.setEncoding('utf8')
      const reader = res[Symbol.asyncIterator]()
      let pending = ''
      return async (type) => {
        while (true) {
          while (!pending.includes('\n\n')) {
            const chunk = await reader.next()
            assert(!chunk.done, 'stream ended before ' + type)
            pending += chunk.value
          }
          const pos = pending.indexOf('\n\n')
          const frame = pending.slice(0, pos)
          pending = pending.slice(pos + 2)
          if (!frame.startsWith('data: ')) continue
          const event = JSON.parse(frame.slice(6))
          if (event.type === type) return event
        }
      }
    }
    return { send, events }
  }
  async function account(name) {
    const participant = client()
    const { user } = await participant.send('register', 'POST', { name, password: 'test passphrase 42' })
    return { ...participant, ...user }
  }
  return { client, account, start, port }
}

test('HTTP protects sessions, distinguishes login from membership and validates JSON before dispatch', async (t) => {
  const { client, account } = await fixture(t)
  const { send } = client()
  assert.deepEqual(await send('session'), { user: null, transport: 'sse' })
  await send('projects', 'GET', null, 401)
  await send('login', 'POST', {}, 403, { Origin: 'https://other.example.org' })
  await send('login', 'POST', {}, 415, { 'Content-Type': 'text/plain' })
  await send('login', 'POST', 'not JSON', 400)
  await send('login', 'POST', '[]', 400)
  await send('login', 'POST', { name: 'x'.repeat(17000) }, 413)
  await send('site', 'GET', null, 404)
  await send('/view.html?site=1', 'GET', null, 404)
  await send('/', 'GET', null, 404, { Host: 'unknown.example.net' })
  const owner = await account('Owner')
  assert.equal((await owner.send('session')).user.id, owner.id)
  const project =
    'projects/' + (await owner.send('projects', 'POST', { name: '试作', html: '<h1>欢迎</h1>' })).project.id
  await send(project + '/events', 'GET', null, 401)
  const stranger = await account('Guest')
  for (const path of ['', '/data', '/domains', '/live', '/events'])
    await stranger.send(project + path, 'GET', null, 403)
  await owner.send('logout', 'POST')
  await owner.send(project, 'GET', null, 401)
})

test(
  'HTTP and SSE coordinate real sessions, project changes, records, role updates and revocation',
  { timeout: 10000 },
  async (t) => {
    const { account } = await fixture(t)
    const owner = await account('工作室')
    const editor = await account('设计师')
    const {
      project: { id },
    } = await owner.send('projects', 'POST', { name: '抽奖', html: 'hello' })
    const path = 'projects/' + id
    const ownerEvent = await owner.events(id)
    assert.deepEqual((await ownerEvent('presence')).online, [owner.id])
    const invite = await owner.send(path + '/invites', 'POST', { role: 'editor' })
    await editor.send('join', 'POST', { token: invite.token })
    const editorEvent = await editor.events(id)
    assert.deepEqual((await ownerEvent('presence')).online, [owner.id, editor.id])
    assert.deepEqual((await editorEvent('presence')).online, [owner.id, editor.id])
    assert.equal((await editor.send(path + '/live')).html, 'hello')
    const updates = [{ clientID: editor.id + ':' + crypto.randomUUID(), changes: [[0, '!'], 5] }]
    await editor.send(path + '/live/changes', 'POST', { clock: 0, updates })
    assert.equal((await ownerEvent('changes')).clock, 1)
    assert.equal((await owner.send(path + '/live')).html, '!hello')
    await editor.send(path + '/live/save', 'POST', { name: '抽奖', clock: 1, version: 1 })
    assert.equal((await ownerEvent('revision')).version, 2)
    const { collection } = await editor.send(path + '/data', 'POST', { name: '奖品' })
    await ownerEvent('data')
    assert.equal((await owner.send(path + '/data')).collections[0].id, collection.id)
    await owner.send(path + '/domains/publication', 'PUT', { version: 2 })
    await editorEvent('domains')
    await owner.send(path + '/members/' + editor.id, 'PATCH', { role: 'viewer' })
    await editorEvent('members')
    await editor.send(path + '/live/changes', 'POST', { clock: 1, updates }, 403)
    await editor.send(path + '/data', 'POST', { name: '访客' }, 403)
    await editor.send(path + '/domains/publication', 'DELETE', {}, 403)
    assert.equal((await editor.send(path + '/data')).collections[0].name, '奖品')
    await owner.send(path + '/members/' + editor.id, 'DELETE')
    await editorEvent('revoked')
    assert.deepEqual((await ownerEvent('presence')).online, [owner.id])
    await editor.send(path + '/events', 'GET', null, 403)
    await owner.send('logout', 'POST')
    await ownerEvent('revoked')
  },
)

test('custom domain controls TLS, static routing and public snapshots through persistence and withdrawal', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'forma-http-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const filename = join(folder, 'private', 'work.sqlite')
  let proof
  const target = 'sites.example.net',
    hostname = 'lucky.example.org'
  const { account, client, start, port } = await fixture(t, {
    filename,
    target,
    origin: 'https://studio.example.net',
    resolver: {
      async resolveTxt() {
        return [[proof]]
      },
      async resolveCname() {
        return [target]
      },
    },
  })
  assert.equal(statSync(dirname(filename)).mode & 0o077, 0)
  assert.equal(statSync(filename).mode & 0o077, 0)
  const owner = await account('发布者')
  const { send } = client()
  const app = { name: '节日', html: '开奖' }
  const {
    project: { id },
  } = await owner.send('projects', 'POST', app)
  const path = 'projects/' + id + '/domains'
  const ask = 'tls?domain=' + hostname
  const local = { Host: '127.0.0.1:' + port }
  const site = (path, status = 200) => send(path, 'GET', null, status, { Host: hostname })
  const {
    domains: [record],
  } = await owner.send(path, 'POST', { hostname })
  proof = record.value
  await site('/', 404)
  await owner.send(path + '/' + record.id + '/verify', 'POST')
  await send(ask, 'GET', null, 403, local)
  await send('live/' + id, 'GET', null, 404)
  await owner.send(path + '/publication', 'PUT', { version: 1 })
  await send(ask, 'GET', null, 204, local)
  await send(ask, 'GET', null, 404)
  await send(ask, 'GET', null, 404, { ...local, 'X-Forwarded-For': '192.0.2.1' })
  await owner.send('projects/' + id, 'PUT', { name: '草稿', html: '未公开', version: 1 })
  start()
  assert.deepEqual(await send('live/' + id), app)
  assert.deepEqual(await site('/api/cloud/site'), app)
  assert.equal((await site('/', 302)).location, '/view.html?site=1')
  for (const path of ['/view.html?site=1', '/assets/view-A2s.js', '/mark.svg'])
    assert.equal((await site(path)).static, path)
  for (const path of [
    '/index.html',
    '/api/cloud/session',
    '/api/cloud/live/' + id,
    '/api/codex',
    '/assets/..%2findex.html',
    '/assets/../index.html',
    '/assets/a.js/../../api/team',
    '/assets/page.html',
  ])
    await site(path, 404)
  await owner.send('/api/cloud/projects', 'POST', app, 404, { Host: hostname })
  await owner.send(path + '/publication', 'DELETE')
  await site('/api/cloud/site', 404)
  await send('live/' + id, 'GET', null, 404)
  await send(ask, 'GET', null, 403, local)
})
