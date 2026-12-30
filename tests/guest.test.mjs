import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { guestApi } from '../server/guest.mjs'
import { prepareGuestPage } from '../src/guest-assets.mjs'
import { fakeD1 } from './hosted-harness.mjs'

const origin = 'https://studio.example'
const key = 'only-on-server'
const page =
  '<!doctype html><html><head><title>任务</title></head><body><button>添加</button><script>localStorage.setItem("tasks","[]")</script></body></html>'
const prompt = '做一个项目任务列表'
function setup(t) {
  const sqlite = new DatabaseSync(':memory:')
  t.after(() => sqlite.close())
  sqlite.exec(readFileSync(new URL('../drizzle/0003_guest_quota.sql', import.meta.url), 'utf8'))
  const env = { DB: fakeD1(sqlite), OPENROUTER_API_KEY: key, FORMA_CODEX_START: String(Date.now() - 2000) }
  const config = async () => (await guestApi(new Request(origin + '/api/config'), env)).json()
  const generate = (transport, data = {}, extra = {}) =>
    guestApi(
      new Request(origin + '/api/generate', {
        method: 'POST',
        headers: { origin, 'Content-Type': 'application/json', 'cf-connecting-ip': '192.0.2.1', ...extra },
        body: JSON.stringify({ variant: 'A', prompt, ...data }),
      }),
      env,
      transport,
    )
  const stats = () =>
    sqlite
      .prepare(
        'SELECT count(*) AS total,count(*) FILTER(WHERE active_until>0) as active FROM guest_generations',
      )
      .get()
  return { generate, config, stats, env }
}
async function frames(response) {
  assert.match(response.headers.get('content-type'), /application\/x-ndjson/)
  return (await response.text())
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
}

function feed(html = page, status = 'completed') {
  const messages = [
    { type: 'response.created', response: { id: 'private-identifier' } },
    { type: 'response.reasoning_summary_text.delta', delta: 'hidden-content' },
    { type: 'response.output_text.delta', delta: html },
    {
      type: 'response.' + status,
      response: { status, output: [{ type: 'message', content: [{ type: 'output_text', text: html }] }] },
    },
  ]
  const text =
    ': keep-alive\r\n\r\n' +
    messages
      .map((data) => 'event: ' + data.type + '\r\ndata: ' + JSON.stringify(data) + '\r\n\r\n')
      .join('') +
    'data: [DONE]\n\n'
  const bytes = new TextEncoder().encode(text)
  const body = new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += 13) c.enqueue(bytes.slice(i, i + 13))
      c.close()
    },
  })
  return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
}

test('only a configured seven-day trial advertises a public model, never CLI authority', async (t) => {
  const { generate, env, config, stats } = setup(t)
  const initial = await guestApi(new Request(origin + '/api/config'), env)
  const cookie = initial.headers.get('set-cookie')
  assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/)
  const repeated = await guestApi(
    new Request(origin + '/api/config', { headers: { cookie: cookie.split(';')[0] } }),
    env,
  )
  assert.equal(repeated.headers.has('set-cookie'), false)
  const info = await config()
  assert.equal(info.codex, false)
  assert.equal(info.team, false)
  assert.deepEqual(info.models, ['GPT-5.3-Codex'])
  assert.equal(info.guest.daily, 24)
  assert.equal(info.guest.perVisitor, 6)
  assert.equal(info.guest.expiresAt, Number(env.FORMA_CODEX_START) + 7 * 86400000)
  assert.ok(!JSON.stringify(info).includes(key))
  const validStart = env.FORMA_CODEX_START
  for (const start of [undefined, '', 0, 'not-a-day', Date.now() + 60000, Date.now() - 7 * 86400000]) {
    env.FORMA_CODEX_START = start
    assert.equal((await config()).available, false)
    assert.equal((await generate(() => assert.fail())).status, 503)
  }
  env.FORMA_CODEX_START = validStart
  delete env.OPENROUTER_API_KEY
  assert.equal((await config()).available, false)
  assert.equal((await generate(() => assert.fail())).status, 503)
  assert.equal(stats().total, 0)
})

test('no proxies, arbitrary roles, remote tool calls or other-origin spending', async (t) => {
  const { generate, stats } = setup(t)
  for (const body of [
    { provider: 'codex' },
    { team: true },
    { model: 'another' },
    { url: 'https://example.org' },
    { messages: [] },
    { prompt: ' ' },
    { variant: 'C' },
    { prompt: ['task'] },
    { previous: null },
  ])
    assert.equal((await generate(() => assert.fail(), body)).status, 400)
  assert.equal((await generate(() => assert.fail(), { previous: '大'.repeat(23000) })).status, 413)
  assert.equal((await generate(() => assert.fail(), {}, { origin: 'null' })).status, 403)
  assert.equal((await generate(() => assert.fail(), {}, { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await generate(() => assert.fail(), {}, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal(stats().total, 0)
})

test('anonymous generate and iterate use only the fixed Codex endpoint, D1 count, visible progress and final output', async (t) => {
  const { generate, stats } = setup(t)
  const revised = page.replace('添加', '新任务')
  const inputs = []
  const transport = async (url, init) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/responses')
    assert.equal(init.headers.Authorization, 'Bearer ' + key)
    assert.equal(init.redirect, 'error')
    inputs.push(JSON.parse(init.body))
    return feed(inputs.length === 1 ? page : revised)
  }
  const first = await generate(transport)
  assert.equal(first.headers.get('x-forma-remaining'), '5')
  const cookie = first.headers.get('set-cookie').split(';')[0]
  const events = await frames(first)
  assert.deepEqual(events.at(-1), { type: 'result', model: 'GPT-5.3-Codex', html: page })
  assert.ok(!/only-on-server|private-identifier|hidden-content/.test(JSON.stringify(events)))
  assert.ok(events.some((x) => x.step?.kind === 'generate' && x.step.status === 'running'))
  assert.ok(events.some((x) => x.step?.kind === 'check' && x.step.status === 'done'))
  const second = await generate(
    transport,
    { previous: page, prompt: '把添加改成新任务', variant: 'B' },
    { cookie },
  )
  assert.equal(second.headers.get('x-forma-remaining'), '4')
  assert.equal((await frames(second)).at(-1).html, revised)
  assert.equal(inputs[0].input[0].content, prompt)
  assert.equal(inputs[0].model, 'openai/gpt-5.3-codex')
  assert.equal(inputs[0].store, false)
  assert.equal(inputs[0].stream, true)
  assert.equal(inputs[0].tools, undefined)
  assert.ok(inputs[1].input[0].content.includes(page))
  assert.equal(inputs[1].input[1].content, '把添加改成新任务')
  assert.equal(stats().active, 0)
  const busy = await generate(transport)
  assert.equal(busy.status, 429)
  assert.ok(busy.headers.has('retry-after'))
  assert.equal(inputs.length, 2)
})

test('never surface raw provider errors, reasoning, incomplete streams or broken code as a usable page', async (t) => {
  for (const transport of [
    () => new Response(key, { status: 401 }),
    () => feed(page, 'incomplete'),
    () => feed(page.replace('localStorage', 'const = invalid')),
    () => feed(page.replace('<button>', '<img src="https://example.org"><button>')),
    () =>
      new Response('data: {"type":"error","message":"' + key + '"}\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      }),
    () => new Response('data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }),
    () => Promise.reject(Error(key)),
  ]) {
    const { generate, stats } = setup(t)
    const list = await frames(await generate(transport))
    assert.equal(list.at(-1).type, 'error')
    assert.ok(!JSON.stringify(list).includes(key))
    assert.ok(!list.some((x) => x.type === 'result'))
    assert.equal(stats().active, 0)
    assert.equal(stats().total, 1)
  }
})

test('cancelling disconnects the provider and frees the lease without refunding the trial', async (t) => {
  const { generate, stats } = setup(t)
  let signal
  const response = await generate(
    (_, init) =>
      new Promise((_, reject) => {
        signal = init.signal
        signal.addEventListener('abort', () => reject(Error('cancel')))
      }),
  )
  assert.equal(stats().active, 1)
  await response.body.cancel()
  await new Promise((resolve) => setImmediate(resolve))
  assert.ok(signal.aborted)
  assert.equal(stats().total, 1)
  assert.equal(stats().active, 0)
})

test('the iteration payload leaves images on the device and restores original bytes within the page budget', () => {
  const uri = 'data:image/webp;base64,' + 'A'.repeat(1024 * 1024)
  const html = '<img src="' + uri + '"><div style="background:url(' + uri + ')"></div>'
  const page = prepareGuestPage(html)
  assert.equal(page.source.includes('base64'), false)
  assert.equal(page.restore(page.source), html)
  assert.throws(() => page.restore('#forma-asset-1-end'.repeat(17)), /超过/)
  assert.throws(() => page.restore('#forma-asset-3-end'), /引用/)
  assert.equal(prepareGuestPage(undefined).source, undefined)
})
