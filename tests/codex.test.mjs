import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { once } from 'node:events'
import { applyEdits } from '../server/page-actions.mjs'
import { handleApi } from '../server/api.mjs'

const html =
  '<!doctype html><html><body><button>保存</button><script>localStorage.setItem("item","done")</script></body></html>'
const body = { prompt: '加一个按钮', previous: html, variant: 'A', provider: 'codex' }

async function fixture(t, cli) {
  const server = createServer((req, res) => handleApi(req, res, cli))
  t.after(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = '127.0.0.1:' + server.address().port
  return (overrides = {}, payload = body) =>
    new Promise((resolve, reject) => {
      const req = request(
        'http://' + host + (payload ? '/api/generate' : '/api/config'),
        {
          method: payload ? 'POST' : 'GET',
          headers: {
            host,
            'content-type': 'application/json',
            origin: 'http://' + host,
            'sec-fetch-site': 'same-origin',
            ...overrides,
          },
        },
        (res) => {
          let raw = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => (raw += chunk))
          res.on('end', () => resolve({ status: res.statusCode, ...JSON.parse(raw) }))
        },
      )
      req.on('error', reject)
      req.end(payload ? JSON.stringify(payload) : undefined)
    })
}

test('normal servers never enable or route CLI requests', async (t) => {
  const send = await fixture(t)
  assert.equal((await send({}, null)).codex, undefined)
  assert.equal((await send()).status, 403)
  assert.equal((await send({}, { ...body, provider: 'other' })).status, 400)
})

test('local Codex requires the expected host and same-origin browser request', async (t) => {
  let calls = 0
  const send = await fixture(t, async () => {
    calls++
    return html
  })
  assert.equal((await send({}, null)).codex, true)
  for (const headers of [
    { host: 'example.org' },
    { origin: 'null' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'none' },
    { 'x-forwarded-host': 'public.example' },
    { forwarded: 'for=unknown' },
  ]) {
    assert.equal((await send(headers)).status, 403)
  }
  assert.equal(calls, 0)
  assert.deepEqual(await send(), { status: 200, html, model: 'Codex CLI' })
})

test('Codex gets previous HTML, one repair and no server secret on failure', async (t) => {
  const inputs = []
  const send = await fixture(t, async (messages) => {
    inputs.push(structuredClone(messages))
    if (inputs.length === 1) return 'incomplete'
    if (inputs.length === 2) return html
    throw Error('private cli diagnostics')
  })
  const answer = await send()
  assert.equal(answer.html, html)
  assert.equal(inputs.length, 2)
  assert.ok(inputs[0][1].content.includes(html))
  assert.equal(inputs[0][2].content, body.prompt)
  assert.match(inputs[1].at(-1).content, /修复/)
  const failed = await send()
  assert.equal(failed.status, 502)
  assert.doesNotMatch(failed.error, /private/)
})

test('Codex edits use original offsets and preserve literal replacement text', () => {
  const source = '<h1>Coffee</h1>\n<button>Hot</button>'
  const edits = [
    { find: 'Hot', replace: '$1 & Ice' },
    { find: 'Coffee', replace: 'Hot' },
  ]
  assert.equal(applyEdits(source, JSON.stringify({ edits })), '<h1>Hot</h1>\n<button>$1 & Ice</button>')
})

test('malformed, missing, overlapping or ambiguous edits cannot partially change a page', () => {
  const source = 'first two two'
  const good = { find: 'first', replace: 'updated' }
  assert.equal(applyEdits(source, 'incomplete'), undefined)
  for (const bad of [
    null,
    {},
    { find: 'absent', replace: '' },
    { find: 'two', replace: 'one' },
    { find: 'first two', replace: 'new' },
  ]) {
    assert.equal(applyEdits(source, JSON.stringify({ edits: [good, bad] })), undefined)
  }
})
