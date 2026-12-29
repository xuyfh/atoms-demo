import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createTeam } from '../server/team.mjs'
import { forward, openChannel } from '../server/team-channel.mjs'

const [mike, emma, bob, alex] = ['PRIVATE-root', 'PRIVATE-1', 'PRIVATE-2', 'PRIVATE-3']
const brief = '请创建计数器。PRIVATE-brief'
const contract = '内联脚本。PRIVATE-contract'
const page = '<button>计数</button><script>const PRIVATE_COUNT = 1</script>'
const product = '点击按钮增加一次计数。'
const design = '计数使用整数表示。'
const delivered = '已实现计数并检查脚本。'
const reviewed = '已复核按钮和数据更新逻辑。'

async function fixture(t, existing = false) {
  const root = await mkdtemp(join(tmpdir(), 'forma-worker-'))
  let channel
  t.after(async () => {
    try {
      await channel?.close()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
  await writeFile(join(root, 'brief.txt'), brief, { mode: 0o600 })
  if (existing) await writeFile(join(root, 'index.html'), page, { mode: 0o600 })
  const steps = []
  const team = createTeam(root, (step) => steps.push(step), 'emma', contract, existing)
  channel = await openChannel(root, team.call)
  const send = (params) => forward(channel.path, params)
  async function call(threadId, name, args = {}, rejected = false) {
    const response = await send({ _meta: { threadId }, name, arguments: args })
    assert.equal(response.isError, rejected, name + ' / ' + threadId)
    return response.content[0].text
  }
  const deny = (threadId, name, args) => call(threadId, name, args, true)
  const spawn = (ids, fields = {}, type = 'item.completed') =>
    team.accept({
      type,
      item: {
        type: 'collab_tool_call',
        tool: 'spawn_agent',
        status: 'completed',
        sender_thread_id: mike,
        receiver_thread_ids: ids,
        prompt: 'PRIVATE-prompt',
        ...fields,
      },
    })
  team.accept({ type: 'thread.started', thread_id: mike })
  return { root, steps, team, send, call, deny, spawn }
}

test('only a successful native child spawn and matching MCP metadata grant a unique role', async (t) => {
  const { team, send, spawn, call, deny, steps } = await fixture(t)
  for (const params of [{}, { thread: mike }, { threadId: mike }, { _meta: { thread_id: mike } }])
    assert.equal((await send({ name: 'read_brief', ...params })).isError, true)

  team.accept({ type: 'thread.started', thread_id: emma })
  await deny(emma, 'read_brief')
  spawn([emma], {}, 'item.started')
  spawn([emma], { status: 'failed' })
  spawn([emma], { sender_thread_id: bob })
  spawn([emma], { tool: 'wait_agent' })
  spawn([mike, bob])
  await deny(bob, 'take_task', { role: 'bob' })
  assert.equal(await call(mike, 'read_brief'), brief)
  await deny(mike, 'take_task', { role: 'emma' })
  await deny(emma, 'take_task', { role: 'emma' })
  spawn([emma, alex])
  await deny(emma, 'take_task', { role: 'mike' })
  await deny(emma, 'take_task', { role: 'emma', threadId: mike })
  await deny(emma, 'submit_work', { summary: product })
  const task = await call(emma, 'take_task', { role: 'emma' })
  assert.equal(await call(emma, 'take_task', { role: 'emma' }), task)
  await deny(emma, 'take_task', { role: 'bob' })
  await deny(bob, 'take_task', { role: 'emma' })
  spawn(['PRIVATE-grandchild'], { sender_thread_id: emma })
  await deny('PRIVATE-grandchild', 'take_task', { role: 'bob' })
  await call(bob, 'take_task', { role: 'bob' })
  for (const id of [mike, emma, bob]) {
    await deny(id, 'write_page', { html: page })
    await deny(id, 'edit_page', { edits: [{ find: '1', replace: '2' }] })
    await deny(id, 'check_page')
  }
  assert.deepEqual(
    steps.filter((s) => s.kind === 'delegate').map((s) => s.actor),
    ['emma', 'bob'],
  )
  team.accept({ type: 'turn.completed' })
  await deny(bob, 'submit_work', { summary: design })
  assert.equal(team.finish(false), false)
})

test('parallel plans feed the engineer, a changed page needs a fresh check and a final full review', async (t) => {
  const { team, steps, root, spawn, call, deny } = await fixture(t, true)
  await call(mike, 'read_brief')
  spawn([emma, bob, alex])
  const [task, architecture] = await Promise.all([
    call(emma, 'take_task', { role: 'emma' }),
    call(bob, 'take_task', { role: 'bob' }),
  ])
  assert.match(task, /指定成员/)
  assert.ok(task.includes(brief))
  assert.match(architecture, /@emma/)
  const dispatch = steps.filter((s) => s.actor === 'mike' && s.kind === 'tool')
  assert.equal(dispatch.filter((s) => s.status === 'running').length, 3)
  assert.deepEqual(
    dispatch
      .filter((s) => s.status === 'done')
      .map((s) => s.detail)
      .sort(),
    ['Bob 已领取任务。', 'Emma 已领取任务。'],
  )
  const starts = steps.filter((s) => s.kind === 'delegate')
  assert.equal(starts.length, 2)
  assert.ok(starts.every((s) => s.status === 'running'))
  await deny(alex, 'take_task', { role: 'alex' })
  await call(bob, 'submit_work', { summary: design })
  await deny(bob, 'submit_work', { summary: product })
  await deny(alex, 'take_task', { role: 'alex' })
  await call(emma, 'submit_work', { summary: product })
  const instructions = await call(alex, 'take_task', { role: 'alex' })
  for (const part of [brief, contract, product, design, 'edit_page']) assert.ok(instructions.includes(part))

  await call(alex, 'check_page')
  await deny(alex, 'submit_work', { summary: delivered })
  await call(alex, 'write_page', { html: page.replace('1', '2') })
  await deny(alex, 'submit_work', { summary: delivered })
  await call(alex, 'check_page')
  await call(alex, 'edit_page', { edits: [{ find: '2', replace: ';' }] })
  await deny(alex, 'submit_work', { summary: delivered })
  await deny(alex, 'check_page')
  await deny(alex, 'submit_work', { summary: delivered })
  await call(alex, 'edit_page', { edits: [{ find: ';', replace: '3' }] })
  await call(alex, 'check_page')
  const final = page.replace('1', '3')
  assert.equal(await call(alex, 'read_page'), final)
  await call(mike, 'read_page')
  await call(alex, 'submit_work', { summary: delivered })
  await deny(alex, 'write_page', { html: page })
  await deny(mike, 'submit_work', { summary: reviewed })
  await call(mike, 'read_page', { length: 12 })
  await call(mike, 'read_page', { start: 1 })
  await deny(mike, 'submit_work', { summary: reviewed })
  assert.equal(await call(mike, 'read_page'), final)
  await call(mike, 'submit_work', { summary: reviewed })
  team.accept({ type: 'turn.completed', usage: 'PRIVATE-usage' })
  assert.equal(team.finish(false), true)
  assert.equal(await readFile(join(root, 'index.html'), 'utf8'), final)

  for (const actor of ['emma', 'bob', 'alex']) {
    const pair = steps.filter((s) => s.kind === 'delegate' && s.actor === actor)
    assert.deepEqual(
      pair.map((s) => s.status),
      ['running', 'done'],
    )
    assert.equal(pair[0].id, pair[1].id)
    assert.equal(pair[0].at, pair[1].at)
  }
  assert.deepEqual(
    steps.filter((s) => s.kind === 'message').map((s) => [s.actor, s.title]),
    [
      ['bob', design],
      ['emma', product],
      ['alex', delivered],
      ['mike', reviewed],
    ],
  )
  assert.ok(steps.some((s) => s.actor === 'alex' && s.kind === 'command' && s.status === 'failed'))
  assert.doesNotMatch(JSON.stringify(steps), /PRIVATE|<script>/)
})

test('even a fully reviewed new page requires an uncancelled native turn completion', async (t) => {
  for (const cancelled of [false, true]) {
    const { team, call, spawn } = await fixture(t)
    await call(mike, 'read_brief')
    spawn([emma, bob])
    await call(emma, 'take_task', { role: 'emma' })
    await call(bob, 'take_task', { role: 'bob' })
    await call(emma, 'submit_work', { summary: product })
    await call(bob, 'submit_work', { summary: design })
    spawn([alex])
    assert.match(await call(alex, 'take_task', { role: 'alex' }), /write_page/)
    await call(alex, 'write_page', { html: page })
    await call(alex, 'check_page')
    assert.equal(await call(alex, 'read_page'), page)
    await call(alex, 'submit_work', { summary: delivered })
    assert.equal(await call(mike, 'read_page'), page)
    await call(mike, 'submit_work', { summary: reviewed })
    if (cancelled) team.accept({ type: 'turn.completed' })
    assert.equal(team.finish(cancelled), false)
  }
})

test('only public commentary and valid summaries reach timeline messages', async (t) => {
  const { team, steps, call, deny, spawn } = await fixture(t)
  await call(mike, 'read_brief')
  spawn([emma])
  await call(emma, 'take_task', { role: 'emma' })
  const item = (fields) =>
    team.accept({
      type: 'item.completed',
      item: {
        type: 'agent_message',
        phase: 'commentary',
        text: 'PRIVATE-text',
        arguments: 'PRIVATE-args',
        ...fields,
      },
    })
  item({ phase: 'final_answer' })
  for (const type of ['reasoning', 'command_execution', 'mcp_tool_call', 'error']) item({ type })
  for (const text of [
    '   ',
    '/tmp/PRIVATE-source',
    '<script>PRIVATE</script>',
    '12345678-1234-1234-1234-1234567890ab',
    '字'.repeat(481),
  ]) {
    item({ text })
    await deny(emma, 'submit_work', { summary: text })
  }
  await deny(emma, 'submit_work', { summary: '字'.repeat(321) })
  item({ text: '正在核对需求。' })
  await call(emma, 'submit_work', { summary: product })
  assert.deepEqual(
    steps.filter((s) => s.kind === 'message').map((s) => s.title),
    ['正在核对需求。', product],
  )
  assert.doesNotMatch(JSON.stringify(steps), /PRIVATE/)
  assert.equal(team.finish(false), false)
})

test('cancellation and failed turns settle pending tasks once and ignore late events', async (t) => {
  for (const cancel of [true, false]) {
    const { team, steps, call, deny, spawn } = await fixture(t)
    await call(mike, 'read_brief')
    spawn([emma])
    await call(emma, 'take_task', { role: 'emma' })
    if (!cancel)
      assert.throws(() => team.accept({ type: 'turn.failed', error: 'PRIVATE-failure' }), /团队运行失败/)
    assert.equal(team.finish(cancel), false)
    const end = steps.at(-1)
    assert.equal(end.status, cancel ? 'cancelled' : 'failed')
    assert.equal(end.id, steps.find((s) => s.kind === 'delegate').id)
    const count = steps.length
    await deny(emma, 'submit_work', { summary: product })
    team.accept({
      type: 'item.completed',
      item: { type: 'agent_message', phase: 'commentary', text: '迟到消息' },
    })
    assert.equal(steps.length, count)
    assert.doesNotMatch(JSON.stringify(steps), /PRIVATE/)
  }
})
