import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { handleApi } from '../server/api.mjs'

const ndjson = 'application/x-ndjson'
const html =
  '<!doctype html><html>\n<body><button>保存</button><script>localStorage.getItem("key")</script></body></html>'
const step = { id: 'tool-1', kind: 'read', title: '读取 index.html', at: 100, status: 'running' }

async function fixture(t, cli) {
  const server = createServer((req, res) => handleApi(req, res, cli))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return (headers = {}, changes = {}) =>
    fetch(origin + '/api/generate', {
      method: 'POST',
      headers: {
        origin,
        accept: ndjson,
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
        ...headers,
      },
      body: JSON.stringify({ variant: 'A', prompt: '添加保存按钮', provider: 'codex', ...changes }),
    })
}

async function* events(response) {
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), ndjson + '; charset=utf-8')
  let pending = ''
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (pending + chunk).split('\n')
    pending = lines.pop()
    for (const line of lines) yield JSON.parse(line)
  }
  assert.equal(pending, '', 'all events end with a newline')
}

test('flushes live updates before the result and validates once', { timeout: 4000 }, async (t) => {
  const gate = Promise.withResolvers()
  t.after(gate.resolve)
  const done = { ...step, status: 'done', ended: 180, detail: '两行内容\n已读取' }
  const send = await fixture(t, async (_messages, _signal, _previous, emit) => {
    emit(step)
    await gate.promise
    emit(done)
    return html
  })
  const stream = events(await send())
  assert.deepEqual((await stream.next()).value, { type: 'step', step })
  gate.resolve()
  const rest = await Array.fromAsync(stream)
  assert.deepEqual(rest[0], { type: 'step', step: done })
  assert.equal(rest.length, 4)
  const [start, finish] = rest.slice(1, 3).map((event) => event.step)
  assert.equal(start.status, 'running')
  assert.equal(start.kind, 'check')
  assert.equal(start.id, finish.id)
  assert.equal(start.at, finish.at)
  assert.equal(finish.status, 'done')
  assert.ok(finish.ended >= finish.at)
  assert.deepEqual(rest.at(-1), { type: 'result', html, model: 'Codex CLI' })
})

test('a failed check starts one repair and a distinct second check without streaming the broken source', async (t) => {
  let calls = 0
  const send = await fixture(t, async () => (++calls === 1 ? 'private broken draft' : html))
  const frames = await Array.fromAsync(events(await send()))
  assert.equal(calls, 2)
  assert.deepEqual(frames.pop(), { type: 'result', html, model: 'Codex CLI' })
  assert.doesNotMatch(JSON.stringify(frames), /private|localStorage/)
  assert.deepEqual(
    frames.map(({ step }) => [step.kind, step.status]),
    [
      ['check', 'running'],
      ['check', 'failed'],
      ['repair', 'running'],
      ['check', 'running'],
      ['check', 'done'],
      ['repair', 'done'],
    ],
  )
  assert.notEqual(frames[0].step.id, frames[3].step.id)
  assert.equal(frames[2].step.id, frames[5].step.id)
  assert.match(frames[1].step.detail, /不完整/)
})

test('repair failures and CLI exceptions emit a single safe terminal error', async (t) => {
  let calls = 0
  const send = await fixture(t, async () => {
    if (++calls === 2) throw Error('private CLI failure')
    return 'private draft'
  })
  for (const message of [/Codex 生成失败/, /自动修复后/]) {
    const frames = await Array.fromAsync(events(await send()))
    assert.equal(frames.filter((frame) => frame.type !== 'step').length, 1)
    assert.equal(frames.at(-1).type, 'error')
    assert.match(frames.at(-1).error, message)
    assert.equal(frames.at(-2).step.kind, 'repair')
    assert.equal(frames.at(-2).step.status, 'failed')
    assert.doesNotMatch(JSON.stringify(frames), /private/)
  }
  assert.equal(calls, 4)
})

test('a timeout during generation ends the open stream with a safe error', async (t) => {
  const timeout = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => timeout.signal)
  const send = await fixture(t, async (_messages, _signal, _previous, emit) => {
    emit(step)
    timeout.abort(new Error('private timeout reason'))
    return html
  })
  const frames = await Array.fromAsync(events(await send()))
  assert.deepEqual(
    frames.map((frame) => frame.type),
    ['step', 'error'],
  )
  assert.match(frames[1].error, /超时/)
  assert.doesNotMatch(JSON.stringify(frames), /private|localStorage/)
})

test('a cancelled stream stops the in-flight CLI and cannot start a repair', { timeout: 4000 }, async (t) => {
  const aborted = Promise.withResolvers()
  let calls = 0
  const send = await fixture(t, async (_messages, signal, _previous, emit) => {
    calls++
    emit(step)
    await once(signal, 'abort')
    aborted.resolve()
    return ''
  })
  const stream = events(await send())
  assert.deepEqual((await stream.next()).value, { type: 'step', step })
  await stream.return()
  await aborted.promise
  assert.equal(calls, 1)
})

test('streaming is explicitly negotiated and retains preflight errors as ordinary JSON', async (t) => {
  let calls = 0
  const send = await fixture(t, async (_messages, _signal, _previous, emit) => {
    calls++
    emit(step)
    return html
  })
  for (const headers of [{ origin: 'null' }, { 'sec-fetch-site': 'none' }, { forwarded: 'for=unknown' }]) {
    const response = await send(headers)
    assert.equal(response.status, 403)
    assert.match(response.headers.get('content-type'), /^application\/json/)
    assert.ok((await response.json()).error)
  }
  const bad = await send({}, { prompt: '' })
  assert.equal(bad.status, 400)
  assert.ok((await bad.json()).error)
  assert.equal(calls, 0)
  const legacy = await send({ accept: '*/*' })
  assert.deepEqual(await legacy.json(), { html, model: 'Codex CLI' })
  assert.equal(calls, 1)
})
