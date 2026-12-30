import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { handleApi } from '../server/api.mjs'

const html =
  '<!doctype html><html><body><button>查看</button><script>localStorage.getItem("x")</script></body></html>'
const draft = { provider: 'codex', team: true, prompt: '做一个日程表', variant: 'A' }
const stream = { accept: 'application/x-ndjson' }
const teamModel = 'Codex CLI · 团队'

// Never reach an upstream model, even if the shell has a configured API key.
delete process.env.AI_API_KEY

async function fixture(t, cli, available) {
  const server = createServer((req, res) => handleApi(req, res, cli, available))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return {
    config: async (headers = {}) => (await fetch(origin + '/api/config', { headers })).json(),
    send: (overrides = {}, headers = {}, signal) =>
      fetch(origin + '/api/generate', {
        method: 'POST',
        headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ ...draft, ...overrides }),
        signal,
      }),
  }
}

async function events(res) {
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /^application\/x-ndjson/)
  return (await res.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}

test('team mode is advertised and accepted only by a capable local CLI server', async (t) => {
  let calls = 0
  const cli = async () => {
    calls++
    return html
  }
  const plain = await fixture(t, undefined, true)
  assert.deepEqual(await plain.config(), { available: false, models: [] })
  assert.equal((await plain.send()).status, 403)
  const solo = await fixture(t, cli)
  assert.deepEqual(await solo.config(), { available: false, models: [], codex: true })
  const unavailable = await solo.send({}, stream)
  assert.equal(unavailable.status, 503)
  assert.match((await unavailable.json()).error, /单人模式/)
  const team = await fixture(t, cli, true)
  assert.deepEqual(await team.config(), { available: false, models: [], codex: true, team: true })
  const proxy = { 'x-forwarded-for': '127.0.0.1' }
  assert.deepEqual(await team.config(proxy), { available: false, models: [] })
  for (const headers of [proxy, { origin: 'null' }, { 'sec-fetch-site': 'none' }]) {
    assert.equal((await team.send({}, headers)).status, 403)
  }
  assert.equal(calls, 0)
})

test('HD pages survive the request body, streamed draft and final response byte for byte', async (t) => {
  const payload = 'data:image/png;base64,' + 'QUJD'.repeat(1024 * 1024)
  const original = html.replace('<body>', '<body><img src="' + payload + '">')
  const updated = original.replace('查看', '新标题')
  const team = await fixture(
    t,
    async (_messages, _signal, previous, _emit, options) => {
      assert.ok(previous === original)
      options.draft(updated)
      return updated
    },
    true,
  )
  const frames = await events(await team.send({ previous: original }, stream))
  assert.ok(frames.find((f) => f.type === 'draft')?.html === updated)
  assert.ok(frames.at(-1).html === updated)
})

test('malformed team routing fails before opening a stream or running a model', async (t) => {
  let calls = 0
  const { send } = await fixture(
    t,
    async () => {
      calls++
      return html
    },
    true,
  )
  for (const invalid of [
    { provider: undefined },
    { provider: 'other' },
    { team: 'true' },
    { team: 1 },
    { team: null },
    { recipient: 'alex', team: false },
    { recipient: 'mike', team: undefined },
    { recipient: 'Emma' },
    { recipient: 'toString' },
    { recipient: null },
    { recipient: ['alex'] },
  ]) {
    const res = await send(invalid, stream)
    assert.equal(res.status, 400)
    assert.match(res.headers.get('content-type'), /^application\/json/)
  }
  assert.equal(calls, 0)
})

test('delegation is explicit metadata, preserving the prompt, previous document and single-user behavior', async (t) => {
  const inputs = []
  const { send } = await fixture(
    t,
    async (messages, signal, previous, emit, options) => {
      inputs.push({ options, previous, prompt: messages.at(-1).content })
      return html
    },
    true,
  )
  for (const recipient of [undefined, 'mike', 'emma', 'bob', 'alex']) {
    const res = await send({ recipient, previous: html, variant: 'B' })
    assert.deepEqual(await res.json(), { html, model: teamModel })
    assert.deepEqual(inputs.at(-1), {
      options: { team: true, recipient },
      previous: html,
      prompt: draft.prompt,
    })
  }
  assert.deepEqual(await (await send({ team: false })).json(), { html, model: 'Codex CLI' })
  assert.deepEqual(inputs.at(-1).options, { team: false, recipient: undefined })
})

test('team steps stream in order and the delivered page is checked before the terminal result', async (t) => {
  const step = { id: 'review', kind: 'message', title: '已核对范围', actor: 'emma', at: 10, status: 'done' }
  const { send } = await fixture(
    t,
    async (_messages, _signal, _previous, emit, { draft }) => {
      emit(step)
      draft(html)
      emit({ ...step, id: 'acceptance', actor: 'mike', title: '已验收', handoff: true })
      return html
    },
    true,
  )
  const frames = await events(await send({ recipient: 'emma' }, stream))
  assert.deepEqual(frames.shift(), { type: 'step', step })
  assert.deepEqual(frames.shift(), { type: 'draft', html })
  assert.deepEqual(frames.shift(), {
    type: 'step',
    step: { ...step, id: 'acceptance', actor: 'mike', title: '已验收', handoff: true },
  })
  assert.deepEqual(frames.pop(), { type: 'result', html, model: teamModel })
  assert.deepEqual(
    frames.map(({ step }) => [step.kind, step.status]),
    [
      ['check', 'running'],
      ['check', 'done'],
    ],
  )
})

test('team failures never trigger another team run or expose private diagnostics', async (t) => {
  let calls = 0
  const { send } = await fixture(
    t,
    async () => {
      if (++calls === 1) return html.replace('<body>', '<body><img src="https://example.invalid/private">')
      throw Error('private CLI failure')
    },
    true,
  )
  const frames = await events(await send({}, stream))
  assert.equal(calls, 1)
  assert.equal(frames.at(-2).step.status, 'failed')
  assert.equal(frames.at(-1).type, 'error')
  assert.match(frames.at(-1).error, /外部资源.*单人模式/)
  assert.doesNotMatch(JSON.stringify(frames), /private|repair/)
  const res = await send()
  assert.equal(calls, 2)
  assert.equal(res.status, 502)
  const { error } = await res.json()
  assert.match(error, /单人模式/)
  assert.doesNotMatch(error, /private/)
})

test('the team deadline aborts an unfinished run without fallback', async (t) => {
  const timeout = new AbortController()
  let deadline
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    deadline = ms
    return timeout.signal
  })
  const { send } = await fixture(
    t,
    async () => {
      timeout.abort(Error('private'))
      return html
    },
    true,
  )
  const res = await send()
  assert.equal(deadline, 900_000)
  assert.equal(res.status, 504)
  const { error } = await res.json()
  assert.match(error, /超时.*单人模式/)
  assert.doesNotMatch(error, /private/)
})

test('disconnecting a team stream aborts the delegated operation', { timeout: 4000 }, async (t) => {
  const stopped = Promise.withResolvers()
  const { send } = await fixture(
    t,
    async (_messages, signal) => {
      await once(signal, 'abort')
      stopped.resolve()
      return html
    },
    true,
  )
  const client = new AbortController()
  const res = await send({}, stream, client.signal)
  assert.equal(res.status, 200)
  client.abort()
  await stopped.promise
})
