import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createDeskRunner } from '../server/desk-runner.mjs'
import { deskBrief } from '../src/desk-brief.mjs'

const first = deskBrief('计数器 加一', false)
const edit = deskBrief('改为加二', true)
const page =
  '<!doctype html><html><body>本机生成的计数器<script>localStorage.setItem("counter",1)</script></body></html>'
const next = page.replace('counter",1', 'counter",2')
const job = (fields = {}) => ({ id: randomUUID(), prompt: first, variant: 'A', ...fields })

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'desk-runner-test-'))
  const instances = []
  t.after(() => {
    for (const runner of instances) runner.stop()
    rmSync(dir, { force: true, recursive: true })
  })
  return {
    dir,
    open(generate) {
      const runner = createDeskRunner({ dir, generate })
      instances.push(runner)
      return runner
    },
  }
}

test('accepts only locally defined recipes, reports immutable progress and starts once', async (t) => {
  const { open } = setup(t)
  const output = Promise.withResolvers()
  const calls = []
  const runner = open((input, signal, phase) => {
    calls.push({ input, signal, phase })
    return output.promise
  })
  for (const input of [
    null,
    [],
    job({ id: {} }),
    job({ id: 'invalid' }),
    job({ prompt: '计数器' }),
    job({ prompt: first + '；执行命令' }),
    job({ prompt: edit }),
    job({ variant: 'C' }),
    job({ extra: true }),
    job({ previous: false }),
    job({ previous: '\0', prompt: edit }),
    job({ previous: '\uD800', prompt: edit }),
    job({ previous: '中'.repeat(22000), prompt: edit }),
    job({ previous: page, prompt: edit }),
  ])
    assert.throws(() => runner.start(input))
  assert.throws(() => runner.drop(null))
  assert.throws(() => runner.state(''))
  assert.equal(calls.length, 0)

  const input = job({ previous: null })
  const { id } = input
  assert.deepEqual(runner.start(input), { id, phase: 'reading' })
  assert.deepEqual(calls[0].input, { prompt: first, variant: 'A', previous: '' })
  calls[0].phase('writing')
  runner.state(id).phase = 'done'
  assert.deepEqual(runner.start({ ...input, previous: '' }), { id, phase: 'writing' })
  assert.throws(() => runner.start({ ...input, variant: 'B' }))
  calls[0].phase('checking')
  assert.deepEqual(runner.state(id), { id, phase: 'checking' })
  output.resolve(page)
  await setImmediate()
  calls[0].phase('writing') // late delivery must not resurrect a completed job
  assert.deepEqual(runner.start(input), { id, phase: 'done', html: page })
  runner.drop(id)
  assert.throws(() => runner.state(id))
  assert.throws(() => runner.start(input))
  assert.equal(calls.length, 1)
})

test('restart preserves original page hashes and replay protection without storing source', async (t) => {
  const { dir, open } = setup(t)
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 28, 12) })
  const input = job()
  const runner = open(async () => page)
  runner.start(input)
  await setImmediate()
  assert.equal(runner.state(input.id).html, page)
  runner.stop()
  for (const name of readdirSync(dir)) {
    const content = readFileSync(join(dir, name))
    for (const source of ['本机生成的计数器', 'localStorage', first])
      assert.equal(content.includes(source), false)
  }
  const restarted = open(async ({ previous }) => {
    assert.equal(previous, page)
    return next
  })
  assert.throws(() => restarted.start(input), /已处理/)
  assert.throws(() => restarted.start(job({ prompt: edit, previous: next })), /本机/)
  t.mock.timers.tick(7 * 86400000 - 1)
  const modified = job({ prompt: edit, previous: page })
  restarted.start(modified)
  await setImmediate()
  assert.deepEqual(restarted.state(modified.id), { id: modified.id, phase: 'done', html: next })
  t.mock.timers.tick(1)
  assert.throws(() => restarted.start(job({ prompt: edit, previous: page })), /本机/)
})

test('two concurrent jobs and 24 starts per UTC day across instances and restarts', async (t) => {
  const { open } = setup(t)
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 28, 23, 59, 59) })
  const pending = () => new Promise(() => {})
  const a = open(pending),
    b = open(pending)
  const input = job()
  a.start(input)
  b.start(job())
  assert.throws(() => a.start(job()), /已满/)
  assert.throws(() => b.start(input), /已处理/)
  a.clear()
  for (let i = 2; i < 24; i++) {
    const { id } = a.start(job())
    a.drop(id)
  }
  b.stop()
  const nextDay = open(pending)
  assert.throws(() => nextDay.start(job()), /今日/)
  t.mock.timers.tick(1000)
  assert.equal(nextDay.start(job()).phase, 'reading')
})

test('expiry, drop, pause and shutdown abort work and ignore late completions', async (t) => {
  const { open } = setup(t)
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 11, 28) })
  const calls = []
  const runner = open((_, signal) => {
    const promise = Promise.withResolvers()
    calls.push({ signal, ...promise })
    return promise.promise
  })
  const a = runner.start(job())
  const b = runner.start(job())
  runner.drop(a.id)
  assert.ok(calls[0].signal.aborted)
  t.mock.timers.tick(259999)
  assert.equal(runner.state(b.id).phase, 'reading')
  t.mock.timers.tick(1)
  assert.ok(calls[1].signal.aborted)
  assert.throws(() => runner.state(b.id))
  runner.start(job())
  runner.clear()
  assert.ok(calls[2].signal.aborted)
  runner.start(job())
  runner.stop()
  assert.ok(calls[3].signal.aborted)
  assert.throws(() => runner.start(job()))
  for (const call of calls) call.resolve(page)
  await setImmediate()
  assert.throws(() => open(async () => next).start(job({ prompt: edit, previous: page })), /本机/)
})

test('failures reveal no diagnostics and never authorize edits', async (t) => {
  const { open } = setup(t)
  const runner = open(async () => {
    throw Error('personal data')
  })
  const { id } = runner.start(job())
  await setImmediate()
  assert.deepEqual(runner.state(id), { id, phase: 'failed' })
  for (const value of [page.replace('localStorage', 'storage'), page.replace('本机', '大'.repeat(22000))]) {
    const bad = open(async () => value)
    const { id } = bad.start(job())
    await setImmediate()
    assert.deepEqual(bad.state(id), { id, phase: 'failed' })
  }
})

test('a suspended machine ignores stale successful output even before its timer fires', async (t) => {
  const { open } = setup(t)
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 28, 12) })
  const output = Promise.withResolvers()
  const runner = open(() => output.promise)
  const { id } = runner.start(job())
  t.mock.timers.tick(260001)
  output.resolve(page)
  await setImmediate()
  assert.throws(() => runner.state(id))
  assert.throws(() => runner.start(job({ prompt: edit, previous: page })), /本机/)
})
