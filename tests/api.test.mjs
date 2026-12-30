import { MAX_HTML } from '../src/limits.mjs'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { handleApi } from '../server/api.mjs'
import config from '../api/config.mjs'
import generate from '../api/generate.mjs'

const html = '<!DOCTYPE html><html><body>演示<script>localStorage.setItem("a", "1")</script></body></html>'
const draft = { prompt: '做一个计数器', variant: 'A' }
const requests = []
const key = 'test-only-credential'
let reply
let base
let upstream

async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}

const provider = createServer(async (req, res) => {
  const parts = []
  for await (const part of req) parts.push(part)
  requests.push({ url: req.url, auth: req.headers.authorization, ...JSON.parse(Buffer.concat(parts)) })
  reply(res)
})
const server = createServer(async (req, res) => {
  if (req.headers['x-test-vercel']) {
    if (req.method === 'GET') return config(req, res)
    const parts = []
    for await (const part of req) parts.push(part)
    req.body = JSON.parse(Buffer.concat(parts))
    return generate(req, res)
  }
  if (!(await handleApi(req, res))) res.writeHead(404).end()
})

before(async () => {
  upstream = (await listen(provider)) + '/v1/'
  base = await listen(server)
  process.env.AI_API_KEY = key
  process.env.AI_MODEL = 'designer'
  process.env.AI_BASE_URL = upstream
  delete process.env.AI_MODEL_B
})

after(() => {
  for (const s of [server, provider]) {
    s.close()
    s.closeAllConnections()
  }
})

function send(body = draft, headers = {}, signal) {
  return fetch(base + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
    body: JSON.stringify(body),
    signal,
  })
}

function complete(res, content) {
  res.end(JSON.stringify({ choices: [{ message: { content } }] }))
}

test('unconfigured or insecure providers are disabled. Config never returns credentials', async () => {
  delete process.env.AI_API_KEY
  assert.deepEqual(await (await fetch(base + '/api/config')).json(), { available: false, models: [] })
  assert.equal((await send()).status, 503)
  process.env.AI_API_KEY = key
  process.env.AI_BASE_URL = 'http://example.invalid/v1'
  assert.deepEqual(await (await fetch(base + '/api/config')).json(), { available: false, models: [] })
  process.env.AI_BASE_URL = upstream
  const response = await fetch(base + '/api/config?test=1')
  assert.deepEqual(await response.json(), { available: true, models: ['designer'] })
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal((await fetch(base + '/')).status, 404)
  assert.equal((await fetch(base + '/api/generate')).status, 405)
})

test('rejects invalid requests before calling the provider', async () => {
  const count = requests.length
  for (const body of [
    null,
    {},
    { ...draft, prompt: '  ' },
    { ...draft, prompt: 'a'.repeat(4001) },
    { ...draft, previous: 1 },
    { ...draft, previous: '界'.repeat(Math.ceil(MAX_HTML / 3)) },
    { ...draft, variant: 'C' },
  ]) {
    assert.equal((await send(body)).status, 400)
  }
  let status
  await handleApi(
    {
      method: 'POST',
      url: '/api/generate',
      complete: true,
      headers: { 'content-type': 'application/json', 'content-length': String(MAX_HTML * 7) },
    },
    {
      writeHead(code) {
        status = code
      },
      end() {},
    },
  )
  assert.equal(status, 413)
  assert.equal((await send(draft, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await send(draft, { Origin: 'https://elsewhere.invalid' })).status, 403)
  assert.equal((await send(draft, { Origin: 'null' })).status, 403)
  assert.equal(requests.length, count)
})

test('fenced HTML is unwrapped and a single model handles both directions by default', async () => {
  reply = (res) => complete(res, '```html\n' + html + '\n```')
  for (const variant of ['A', 'B']) {
    const response = await send({ ...draft, variant })
    assert.deepEqual(await response.json(), { html, model: 'designer' })
    assert.equal(requests.at(-1).url, '/v1/chat/completions')
    assert.equal(requests.at(-1).auth, 'Bearer ' + key)
    assert.equal(requests.at(-1).messages.at(-1).content, draft.prompt)
  }
  assert.notEqual(requests.at(-2).messages[0].content, requests.at(-1).messages[0].content)
})

test('Vercel adapters accept parsed input, use the alternate model and repair broken script once', async () => {
  process.env.AI_MODEL_B = 'builder'
  const headers = { 'x-test-vercel': 'true' }
  const cfg = await fetch(base + '/api/config', { headers })
  assert.deepEqual(await cfg.json(), { available: true, models: ['designer', 'builder'] })
  const broken = html.replace('localStorage', 'const = localStorage')
  const count = requests.length
  reply = (res) => complete(res, requests.length === count + 1 ? broken : html)
  const response = await send({ prompt: '换成蓝色', previous: html, variant: 'B' }, headers)
  assert.deepEqual(await response.json(), { html, model: 'builder' })
  assert.equal(requests.length, count + 2)
  assert.equal(requests.at(-2).model, 'builder')
  assert.equal(requests.at(-1).model, 'builder')
  const messages = requests.at(-1).messages
  assert.ok(messages[1].content.includes(html))
  assert.equal(messages[2].content, '换成蓝色')
  assert.equal(messages[3].content, broken)
  assert.match(messages[4].content, /语法/)
})

test('external dependencies fail closed after one repair and provider errors are never echoed', async () => {
  const count = requests.length
  reply = (res) => complete(res, html.replace('<body>', '<body><img src="https://example.invalid/a">'))
  const rejected = await send()
  assert.equal(rejected.status, 502)
  assert.equal(requests.length, count + 2)
  reply = (res) => res.writeHead(401).end('credential ' + key)
  const response = await send()
  assert.equal(response.status, 502)
  assert.equal((await response.text()).includes(key), false)
  assert.equal(requests.length, count + 3)
})

test('provider timeout is reported as 504 and malformed data stays private', async (t) => {
  reply = (res) => res.end(JSON.stringify({ internal: key }))
  const malformed = await send()
  assert.equal(malformed.status, 502)
  assert.equal((await malformed.text()).includes(key), false)
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort())
  const deadline = await send()
  assert.equal(deadline.status, 504)
  assert.match((await deadline.json()).error, /超时/)
})

test('closing the client aborts the in-flight model request', { timeout: 4000 }, async () => {
  const ready = Promise.withResolvers()
  const closed = Promise.withResolvers()
  reply = (res) => {
    res.on('close', () => closed.resolve())
    ready.resolve()
  }
  const controller = new AbortController()
  const pending = send(draft, {}, controller.signal)
  await ready.promise
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await closed.promise
})

test('a fifth concurrent generation is rate limited', { timeout: 4000 }, async (t) => {
  // Advance beyond earlier requests so this case tests concurrency alone.
  const later = Date.now() + 61_000
  t.mock.method(Date, 'now', () => later)
  const arrivals = []
  const ready = Promise.withResolvers()
  reply = (res) => {
    arrivals.push(res)
    if (arrivals.length === 4) ready.resolve()
  }
  const pending = Array.from({ length: 4 }, () => send())
  await ready.promise
  assert.equal((await send()).status, 429)
  for (const res of arrivals) complete(res, html)
  for (const response of await Promise.all(pending)) assert.equal(response.status, 200)
})
