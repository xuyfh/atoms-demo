import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { request } from 'node:http'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { createDeskHost } from '../server/desk-host.mjs'

const host = '127.0.0.1:4198'
const same = { 'Sec-Fetch-Site': 'same-origin' }
const events = { ...same, Accept: 'text/event-stream' }
const control = { ...same, Origin: 'http://' + host, 'Content-Type': 'application/json' }

async function fixture(t) {
  const secret = randomBytes(32).toString('base64url')
  const server = createDeskHost({ runner: { stop() {} }, secret })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    const closed = once(server, 'close')
    server.shutdown()
    await closed
  })

  // Exercise the production Host check while only ever connecting to our ephemeral listener.
  async function open(path, headers = {}, body) {
    const req = request({
      hostname: '127.0.0.1',
      port: server.address().port,
      path,
      headers: { Host: host, ...headers },
      method: body === undefined ? 'GET' : 'POST',
      agent: false,
      signal: AbortSignal.timeout(5000),
    })
    req.end(body)
    const [res] = await once(req, 'response')
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.equal(res.headers['cross-origin-resource-policy'], 'same-origin')
    assert.equal(JSON.stringify(res.headers).includes(secret), false)
    return res
  }

  async function read(status, ...args) {
    const res = await open(...args)
    assert.equal(res.statusCode, status)
    let text = ''
    for await (const chunk of res.setEncoding('utf8')) text += chunk
    assert.equal(text.includes(secret), false)
    return { headers: res.headers, text }
  }
  return { open, read, secret }
}

test('desk console serves only its own assets and rejects foreign host, origin and fetch context', async (t) => {
  const { read } = await fixture(t)
  for (const [path, type] of [
    ['/', 'text/html'],
    ['/host.css', 'text/css'],
    ['/host.js', 'application/javascript'],
  ]) {
    const { headers, text } = await read(200, path)
    assert.equal(headers['content-type'].split(';')[0], type)
    assert.match(headers['content-security-policy'], /frame-ancestors 'none'/)
    assert.ok(text.length > 0)
    assert.doesNotMatch(text, /%%SITE%%|FORMA_DESK_SECRET|OPENROUTER_API_KEY/)
    if (path === '/host.js') assert.match(text, /https:\/\/[\w.-]+\.chatgpt\.site/)
    await read(403, path, { Host: 'other.example' })
  }
  await read(403, '/events', { ...events, Host: 'other.example' })
  await read(403, '/events', { ...events, 'Sec-Fetch-Site': 'cross-site' })
  await read(403, '/events', { Accept: 'text/event-stream' })
  await read(403, '/events', same)
  await read(403, '/invite', { ...control, Origin: 'https://other.example' }, '{}')
  await read(403, '/invite', { ...control, 'Sec-Fetch-Site': 'cross-site' }, '{}')
  await read(403, '/invite', { ...control, Host: 'other.example' }, '{}')
  await read(403, '/invite', control, '{"action":"poll"}')
  await read(403, '/poll', control, '{}')
})

test('same-origin event stream emits a signed poll and exposes only aggregate status', async (t) => {
  const { open, read, secret } = await fixture(t)
  const start = Date.now()
  const stream = await open('/events', events)
  assert.equal(stream.statusCode, 200)
  assert.equal(stream.headers['content-type'], 'text/event-stream')
  let event, id
  const stats = { invited: 2, bound: 1, remaining: 23, queued: 0 }
  for await (const line of createInterface({ input: stream })) {
    assert.equal(line.includes(secret), false)
    if (line.startsWith('event: ')) event = line.slice(7)
    if (!line.startsWith('data: ')) continue
    const data = JSON.parse(line.slice(6))
    if (event === 'snapshot') {
      assert.deepEqual(Object.keys(data).sort(), ['jobs', 'online', 'paused', 'stats'])
      assert.deepEqual(data.jobs, [])
      assert.deepEqual(Object.keys(data.stats).sort(), Object.keys(stats).sort())
      if (!data.online) continue
      assert.ok(id)
      assert.deepEqual(data.stats, stats)
      return
    }
    assert.equal(event, 'request')
    assert.equal(id, undefined)
    assert.deepEqual(Object.keys(data).sort(), ['action', 'body', 'id', 'signature'])
    assert.equal(data.action, 'poll')
    assert.equal(data.body, '{}')
    assert.match(data.signature, /^\d+\.[a-f0-9]{64}$/)
    const [stamp, mac] = data.signature.split('.')
    assert.ok(Number(stamp) >= start && Number(stamp) <= Date.now())
    assert.equal(mac, createHmac('sha256', secret).update(stamp + '\npoll\n{}').digest('hex'))
    id = data.id
    const reply = JSON.stringify({ id, status: 200, data: { job: null, stats, token: secret } })
    await read(403, '/reply', { ...control, Origin: 'https://other.example' }, reply)
    await read(200, '/reply', control, reply)
  }
  assert.fail('Stream ended before the host accepted its first poll response')
})
