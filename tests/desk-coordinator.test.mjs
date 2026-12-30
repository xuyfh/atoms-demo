import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createCoordinator } from '../server/desk-coordinator.mjs'

const stats = { invited: 2, bound: 1, remaining: 19, queued: 0 }
const job = (variant = 'A') => ({
  id: crypto.randomUUID(),
  prompt: 'private brief',
  previous: 'private page',
  variant,
})

function setup(t, queue = []) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 11, 28, 12) })
  const calls = [],
    snapshots = [],
    started = [],
    dropped = []
  const states = new Map(),
    responses = new Map()
  let stops = 0
  const runner = {
    start(input) {
      started.push(input)
      if (input.prompt === 'blocked') throw Error('private reason')
      states.set(input.id, { phase: 'reading' })
      return states.get(input.id)
    },
    state(id) {
      return states.get(id)
    },
    drop(id) {
      states.delete(id)
      dropped.push(id)
    },
    clear() {
      for (const id of states.keys()) this.drop(id)
    },
    stop() {
      stops++
      this.clear()
    },
  }
  async function request(action, payload) {
    calls.push({ action, payload })
    if (responses.has(action)) return responses.get(action)(payload)
    if (action === 'poll') return { job: queue.shift() ?? null, stats: { ...stats, credential: 'private' } }
    if (action === 'progress') return { cancelled: false }
    if (action === 'invite')
      return { token: 'private token', expiresAt: Date.now() + 10000, extra: 'private' }
    return { ok: true }
  }
  const controller = createCoordinator({ runner, request, notify: (value) => snapshots.push(value) })
  t.after(() => controller.close())
  return {
    ...controller,
    started,
    dropped,
    states,
    responses,
    snapshots,
    calls,
    stops: () => stops,
    count: (action) => calls.filter((v) => v.action === action).length,
    async tick(ms = 0) {
      t.mock.timers.tick(ms)
      await setImmediate()
    },
  }
}

test('idle and active polling, two-slot ceiling, cancellation and private snapshots', async (t) => {
  const a = job(),
    b = job('B'),
    c = job(),
    queue = []
  const h = setup(t, queue)
  assert.deepEqual(h.snapshot(), {
    online: false,
    paused: false,
    stats: { invited: 0, bound: 0, remaining: 0, queued: 0 },
    jobs: [],
  })
  await h.tick(9000)
  assert.equal(h.calls.length, 0)
  h.setConnected(true)
  await h.tick()
  assert.equal(h.count('poll'), 1)
  queue.push(a, b, c)
  await h.tick(7999)
  assert.equal(h.count('poll'), 1)
  await h.tick(1)
  assert.deepEqual(h.started, [a])
  h.states.set(a.id, { phase: 'writing' })
  await h.tick(2500)
  assert.deepEqual(h.started, [a, b])
  assert.deepEqual(h.snapshot(), {
    online: true,
    paused: false,
    stats,
    jobs: [
      { phase: 'writing', variant: 'A' },
      { phase: 'reading', variant: 'B' },
    ],
  })
  await h.tick(2500)
  assert.equal(h.count('poll'), 3)
  h.responses.set('progress', ({ id }) => ({ cancelled: id === b.id }))
  h.states.set(a.id, { phase: 'checking' })
  await h.tick(2500)
  assert.deepEqual(h.dropped, [b.id])
  assert.deepEqual(h.started, [a, b, c])
  h.states.set(a.id, { phase: 'done', html: 'private HTML' })
  h.states.set(c.id, { phase: 'failed' })
  await h.tick(2500)
  assert.deepEqual(
    h.calls.filter((c) => c.action === 'finish').map((c) => c.payload),
    [
      { id: a.id, html: 'private HTML' },
      { id: c.id, error: 'failed' },
    ],
  )
  assert.deepEqual(h.snapshot().jobs, [])
  for (const value of ['private', a.id, b.id, c.id]) assert.ok(!JSON.stringify(h.snapshots).includes(value))
  h.snapshot().stats.invited = 0
  assert.deepEqual(h.snapshot().stats, stats)
})

test('retry delivery after a short outage without restarting the runner or disclosing errors', async (t) => {
  const a = job()
  const h = setup(t, [a])
  h.setConnected(true)
  await h.tick()
  h.states.set(a.id, { phase: 'done', html: 'private HTML' })
  h.responses.set('finish', () => {
    throw Error('private diagnostic')
  })
  await h.tick(2500)
  assert.equal(h.snapshot().online, false)
  assert.ok(h.snapshot().error)
  assert.equal(h.count('finish'), 1)
  h.setConnected(false)
  await h.tick(9000)
  assert.equal(h.count('finish'), 1)
  h.responses.delete('finish')
  h.setConnected(true)
  await h.tick()
  assert.equal(h.count('finish'), 2)
  assert.equal(h.started.length, 1)
  assert.equal(h.snapshot().online, true)
  assert.equal(h.snapshot().error, undefined)
  assert.deepEqual(h.dropped, [a.id])
  assert.doesNotMatch(JSON.stringify(h.snapshots), /private/)
})

test('long disconnects discard local work and late replies cannot launch stale jobs', async (t) => {
  const a = job(),
    b = job()
  const h = setup(t, [a])
  const delayed = Promise.withResolvers()
  h.setConnected(true)
  await h.tick()
  h.responses.set('poll', () => delayed.promise)
  await h.tick(2500)
  h.setConnected(false)
  await h.tick()
  await h.tick(46000)
  assert.deepEqual(h.dropped, [a.id])
  h.responses.delete('poll')
  h.setConnected(true)
  await h.tick()
  delayed.resolve({ job: b, stats })
  await h.tick()
  assert.deepEqual(h.started, [a])
  assert.equal(h.count('finish'), 0)
  assert.equal(h.snapshot().online, true)
  h.close()
  h.close()
  await h.tick(10000)
  assert.equal(h.stops(), 1)
  assert.equal(h.count('poll'), 3)
})

test('pause drains current work, resume polls immediately, revoke clears work and stops admission', async (t) => {
  const a = job(),
    b = job('B')
  const h = setup(t, [a, b])
  h.setConnected(true)
  await h.tick()
  assert.deepEqual(await h.control('pause'), { ok: true })
  assert.equal(h.snapshot().paused, true)
  h.states.set(a.id, { phase: 'done', html: 'private HTML' })
  await h.tick(2500)
  assert.equal(h.count('finish'), 1)
  await h.tick(8000)
  assert.equal(h.count('poll'), 1)
  await h.control('resume')
  await h.tick()
  assert.equal(h.snapshot().paused, false)
  assert.equal(h.count('poll'), 2)
  await h.control('revoke')
  assert.deepEqual(h.dropped, [a.id, b.id])
  assert.deepEqual(h.snapshot().stats, { invited: 0, bound: 0, queued: 0, remaining: 19 })
  h.setConnected(false)
  h.setConnected(true)
  await h.tick(9000)
  assert.equal(h.snapshot().paused, true)
  assert.equal(h.count('poll'), 2)
})

test('only explicit invites reach the owner and refused starts send a generic failure', async (t) => {
  const bad = { ...job(), prompt: 'blocked' }
  const h = setup(t, [bad])
  h.setConnected(true)
  await h.tick()
  assert.deepEqual(h.calls.find((c) => c.action === 'finish').payload, { id: bad.id, error: 'failed' })
  h.responses.set('invite', () => {
    throw Error('private token')
  })
  await assert.rejects(h.control('invite'), /演示通道/)
  await h.tick(8000)
  assert.equal(h.count('invite'), 1)
  h.responses.delete('invite')
  assert.deepEqual(await h.control('invite'), { token: 'private token', expiresAt: Date.now() + 10000 })
  assert.doesNotMatch(JSON.stringify(h.snapshots), /private/)
  await assert.rejects(h.control('poll'))
})

test('a stalled poll times out, late deliveries are ignored and pausing blocks a claim in flight', async (t) => {
  const h = setup(t)
  const stale = Promise.withResolvers(),
    current = Promise.withResolvers()
  h.responses.set('poll', () => stale.promise)
  h.setConnected(true)
  await h.tick()
  await h.tick(16000)
  assert.equal(h.snapshot().online, false)
  h.responses.set('poll', () => current.promise)
  await h.tick(8000)
  assert.equal(h.count('poll'), 2)
  stale.resolve({ job: job(), stats })
  const action = h.control('pause')
  const received = job()
  current.resolve({ job: received, stats })
  await action
  assert.deepEqual(h.started, [])
  assert.deepEqual(h.calls.find((c) => c.action === 'finish').payload, { id: received.id, error: 'failed' })
  assert.equal(h.snapshot().paused, true)
  assert.equal(h.snapshot().online, true)
  await h.tick(16000)
  assert.equal(h.count('poll'), 2)
})
