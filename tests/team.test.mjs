import { MAX_HTML } from '../src/limits.mjs'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createTeam } from '../server/team.mjs'
import { reactDelivery } from '../server/standalone-react.mjs'
import { pageIssue } from '../server/html.mjs'
import { forward, openChannel } from '../server/team-channel.mjs'
import { pairPlacement } from '../server/scene.mjs'
import { artRequest, generateImage } from '../server/codex-image.mjs'
import sharp from 'sharp'

const [mike, emma, bob, alex] = ['PRIVATE-root', 'PRIVATE-1', 'PRIVATE-2', 'PRIVATE-3']
const brief = '请创建计数器。PRIVATE-brief'
const contract = '内联脚本。PRIVATE-contract'
const page =
  '<!doctype html><html><body><button>计数</button><script>const PRIVATE_COUNT = 1; localStorage.getItem("counter")</script></body></html>'
const emmaTask = { actor: 'emma', title: '确认用户流程', description: '列出确认计数器交互的验收条件。' }
const bobTask = { actor: 'bob', title: '设计计数方案', description: '说明如何保存本机数据。' }
const alexTask = { actor: 'alex', title: '实现计数器', description: '在手机和电脑上都能点击按钮增加次数。' }
const tasks = [emmaTask, bobTask, alexTask]
const product = '点击按钮增加一次计数。'
const design = '计数使用整数表示。'
const delivered = '已实现计数并检查脚本。'
const reviewed = '已复核按钮和数据更新逻辑。'

async function fixture(t, { previous, recipient, renderImage, signal, art, react } = {}) {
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
  if (previous) await writeFile(join(root, 'index.html'), previous, { mode: 0o600 })
  const steps = []
  const drafts = []
  const team = createTeam(
    root,
    (step) => steps.push(step),
    recipient,
    contract,
    !!previous,
    (html) => drafts.push(html),
    { previous, renderImage, signal, art, react },
  )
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
  return { root, steps, drafts, team, send, call, deny, spawn }
}

test('only a successful native child spawn and matching MCP metadata grant a unique role', async (t) => {
  const { team, send, spawn, call, deny, steps } = await fixture(t)
  for (const params of [{}, { thread: mike }, { threadId: mike }, { _meta: { thread_id: mike } }])
    assert.equal((await send({ name: 'read_brief', ...params })).isError, true)

  team.accept({ type: 'thread.started', thread_id: emma })
  await deny(emma, 'read_brief')
  await deny(mike, 'create_plan', { tasks })
  assert.equal(await call(mike, 'read_brief'), brief)
  spawn([alex])
  await deny(alex, 'take_task', { role: 'alex' })
  await call(mike, 'create_plan', { tasks })
  await deny(alex, 'take_task', { role: 'emma' })
  spawn([emma], {}, 'item.started')
  spawn([emma], { status: 'failed' })
  spawn([emma], { sender_thread_id: bob })
  spawn([emma], { tool: 'wait_agent' })
  spawn([mike, bob])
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
    await deny(id, 'write_design', { description: '展示真实设计说明。' })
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
  assert.equal(steps.at(-1).detail, 'Emma 未提交成果。')
})

test('one public plan must have unique roles, the requested specialist and a final engineer', async (t) => {
  const { steps, call, deny, spawn } = await fixture(t, { recipient: 'bob' })
  await call(mike, 'read_brief')
  for (const invalid of [
    [],
    [bobTask],
    [alexTask],
    [alexTask, bobTask],
    [bobTask, bobTask, alexTask],
    [...tasks, alexTask],
    [{ ...bobTask, actor: 'mike' }, alexTask],
    [{ ...bobTask, title: '   ' }, alexTask],
    [{ ...bobTask, title: '不完整\n标题' }, alexTask],
    [{ ...bobTask, title: '字'.repeat(81) }, alexTask],
    [bobTask, { ...alexTask, description: '/tmp/PRIVATE-path' }],
    [bobTask, { ...alexTask, description: '<script>PRIVATE</script>' }],
    [bobTask, { ...alexTask, description: '字'.repeat(481) }],
    [bobTask, { ...alexTask, threadId: alex }],
  ])
    await deny(mike, 'create_plan', { tasks: invalid })
  assert.ok(!steps.some((step) => step.kind === 'plan'))
  await call(mike, 'create_plan', { tasks: [bobTask, alexTask] })
  await deny(mike, 'create_plan', { tasks })
  const plans = steps.filter((step) => step.kind === 'plan')
  assert.equal(plans.length, 1)
  assert.equal(plans[0].actor, 'mike')
  assert.equal(plans[0].title, '创建任务')
  assert.equal(plans[0].status, 'done')
  assert.deepEqual(plans[0].tasks, [bobTask, alexTask])
  spawn([emma, bob, alex])
  await deny(emma, 'take_task', { role: 'emma' })
  const instructions = await call(bob, 'take_task', { role: 'bob' })
  assert.ok(instructions.includes(bobTask.description))
  assert.match(instructions, /指定成员/)
  await deny(bob, 'create_plan', { tasks })
  await deny(alex, 'take_task', { role: 'alex' })
  await call(bob, 'submit_work', { summary: design })
  const handoff = await call(alex, 'take_task', { role: 'alex' })
  assert.ok(handoff.includes(design))
  assert.doesNotMatch(handoff, /Emma|undefined/)
  assert.doesNotMatch(JSON.stringify(steps), /PRIVATE/)
})

test('React teams must implement a component before sign-off and edits strip only the exact runtime', async (t) => {
  const { call, deny, spawn } = await fixture(t, { art: 'general', react: true, renderImage: assert.fail })
  await call(mike, 'read_brief')
  await call(mike, 'create_plan', { tasks: [alexTask] })
  spawn([alex])
  assert.match(await call(alex, 'take_task', { role: 'alex' }), /ReactDOM/)
  await call(alex, 'write_page', { html: page })
  assert.match(await deny(alex, 'check_page'), /ReactDOM/)
  await deny(alex, 'submit_work', { summary: delivered })
  const html = page.replace(
    '</script>',
    ";ReactDOM.createRoot(document.body).render(React.createElement('p',null,2048))</script>",
  )
  await call(alex, 'write_page', { html })
  await call(alex, 'check_page')
  await call(alex, 'submit_work', { summary: delivered })
  const full = (await reactDelivery()).finish(html)
  assert.equal(pageIssue(full), undefined)
  assert.equal((await reactDelivery(full)).previous, html)
  assert.equal((await reactDelivery(full)).finish(html), full)
  const altered = full.replace('data-forma-react>', 'data-forma-react>/*changed*/')
  assert.equal((await reactDelivery(altered)).previous, altered)
})

test('a direct assignment works with no design file, and @Mike remains the reviewer', async (t) => {
  for (const recipient of [undefined, 'mike', 'alex']) {
    const { team, steps, call, deny, spawn, drafts } = await fixture(t, { recipient })
    await call(mike, 'read_brief')
    await call(mike, 'create_plan', { tasks: [alexTask] })
    spawn([alex])
    const request = await call(alex, 'take_task', { role: 'alex' })
    assert.ok(request.includes(alexTask.description))
    assert.doesNotMatch(request, /Emma|Bob|undefined/)
    assert.deepEqual(
      steps.filter((s) => s.kind === 'delegate').map((s) => [s.actor, s.title, s.detail]),
      [['alex', alexTask.title, alexTask.description]],
    )
    await call(alex, 'write_page', { html: page })
    await call(alex, 'check_page')
    await deny(mike, 'submit_work', { summary: reviewed })
    assert.equal(drafts.length, 0)
    await call(alex, 'submit_work', { summary: delivered })
    assert.deepEqual(drafts, [page])
    await deny(alex, 'submit_work', { summary: delivered })
    await deny(mike, 'submit_work', { summary: reviewed })
    await call(mike, 'read_page')
    await call(mike, 'submit_work', { summary: reviewed })
    team.accept({ type: 'turn.completed' })
    assert.equal(team.finish(false), true)
    assert.equal(drafts.length, 1)
    assert.deepEqual(
      steps.filter((s) => s.handoff).map((s) => s.actor),
      ['alex', 'mike'],
    )
    assert.doesNotMatch(JSON.stringify(steps), /PRIVATE|<script>/)
  }
})

test('design notes cannot count as a page, and a failing team check can be repaired in place before preview', async (t) => {
  const { root, steps, call, deny, spawn, drafts } = await fixture(t)
  await call(mike, 'read_brief')
  await call(mike, 'create_plan', { tasks: [alexTask] })
  spawn([alex])
  const prompt = await call(alex, 'take_task', { role: 'alex' })
  assert.match(prompt, /write_design/)
  const description = '正中放大计数按钮，显示今日次数，验收刷新后恢复。'
  await deny(alex, 'write_design', { description: '/tmp/PRIVATE-path' })
  await call(alex, 'write_design', { description })
  assert.equal(await readFile(join(root, 'DESIGN.md'), 'utf8'), description)
  const notes = steps.filter((s) => s.actor === 'alex' && s.title === '写入文件 DESIGN.md')
  assert.deepEqual(
    notes.map((s) => [s.kind, s.status, s.detail]),
    [
      ['write', 'running', description],
      ['write', 'done', description],
    ],
  )
  await deny(alex, 'submit_work', { summary: delivered })
  for (const [html, problem] of [
    [page.replace('</html>', ''), /文件结构/],
    [page.replace('<body>', '<body><img src="https://example.invalid/PRIVATE">'), /外部资源/],
    [page.replace('localStorage', 'sessionStorage'), /localStorage/],
  ]) {
    await call(alex, 'write_page', { html })
    assert.match(await deny(alex, 'check_page'), problem)
    await deny(alex, 'submit_work', { summary: delivered })
  }
  await call(alex, 'write_page', { html: page })
  await call(alex, 'check_page')
  await call(alex, 'edit_page', { edits: [{ find: '= 1', replace: '= 5' }] })
  await deny(alex, 'submit_work', { summary: delivered })
  assert.deepEqual(drafts, [])
  await call(alex, 'check_page')
  await call(alex, 'submit_work', { summary: delivered })
  assert.deepEqual(drafts, [page.replace('= 1', '= 5')])
  const checks = steps.filter((s) => s.kind === 'command' && s.status !== 'running')
  assert.ok(checks.every((s) => s.detail.startsWith('node --check -\n')))
  assert.match(checks[0].detail, /文件结构/)
  assert.match(checks.at(-1).detail, /已通过/)
  assert.doesNotMatch(JSON.stringify(steps), /PRIVATE|<script>/)
})

test('parallel plans feed the engineer, a changed page needs a fresh check and a final full review', async (t) => {
  const { team, steps, root, spawn, call, deny } = await fixture(t, { previous: page, recipient: 'emma' })
  await call(mike, 'read_brief')
  await call(mike, 'create_plan', { tasks })
  spawn([emma, bob, alex])
  const [task, architecture] = await Promise.all([
    call(emma, 'take_task', { role: 'emma' }),
    call(bob, 'take_task', { role: 'bob' }),
  ])
  assert.match(task, /指定成员/)
  assert.ok(task.includes(brief))
  assert.match(architecture, /@emma/)
  assert.equal(
    steps.some((s) => s.kind === 'tool'),
    false,
  )
  assert.deepEqual(
    steps.filter((s) => s.kind === 'plan').map((s) => s.tasks),
    [tasks],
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
  await call(alex, 'edit_page', { edits: [{ find: '2', replace: ')' }] })
  await deny(alex, 'submit_work', { summary: delivered })
  await deny(alex, 'check_page')
  await deny(alex, 'submit_work', { summary: delivered })
  await call(alex, 'edit_page', { edits: [{ find: '= )', replace: '= 3' }] })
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
    steps.filter((s) => s.kind === 'message' && s.handoff === true).map((s) => [s.actor, s.title]),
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

test('only a successful image write emits the Alex asset step; only the draft receives expanded HTML', async (t) => {
  const { root, steps, call, deny, spawn, drafts, team } = await fixture(t)
  await call(mike, 'read_brief')
  await call(mike, 'create_plan', { tasks: [alexTask] })
  spawn([alex])
  const task = await call(alex, 'take_task', { role: 'alex' })
  assert.match(task, /\{\{WINTER_SKY\}\}/)
  await deny(alex, 'generate_scene', scene)
  const img = '<img src="{{WINTER_SKY}}">'
  const source = page.replace('<body>', '<body>' + img)
  const artSteps = () => steps.filter((s) => s.kind === 'tool' && s.title === '使用内置插画 winter-sky.avif')
  await deny(alex, 'write_page', { html: source + img })
  await call(alex, 'write_page', { html: page })
  assert.deepEqual(artSteps(), [])
  await call(alex, 'edit_page', { edits: [{ find: '<body>', replace: '<body>' + img }] })
  assert.equal(await call(alex, 'read_page'), source)
  assert.equal(artSteps()[0].actor, 'alex')
  assert.equal(artSteps()[0].illustration, 'winter-sky.avif')
  assert.equal(artSteps()[0].status, 'done')
  await call(alex, 'edit_page', { edits: [{ find: '计数', replace: '继续计数' }] })
  await call(alex, 'check_page')
  await call(alex, 'submit_work', { summary: delivered })
  const html = await readFile(join(root, 'index.html'), 'utf8')
  assert.deepEqual(drafts, [html])
  assert.match(html, /data:image\/avif;base64,/)
  assert.equal(await call(mike, 'read_page'), source.replace('计数', '继续计数'))
  await call(mike, 'submit_work', { summary: reviewed })
  team.accept({ type: 'turn.completed' })
  assert.equal(team.finish(false), true)
  assert.equal(artSteps().length, 1)
  assert.doesNotMatch(JSON.stringify(steps), /base64|PRIVATE/)
})

test('even a fully reviewed new page requires an uncancelled native turn completion', async (t) => {
  for (const cancelled of [false, true]) {
    const { team, call, spawn } = await fixture(t)
    await call(mike, 'read_brief')
    await call(mike, 'create_plan', { tasks })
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
  await call(mike, 'create_plan', { tasks })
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
    await call(mike, 'create_plan', { tasks })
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

const sampleImage = { src: 'data:image/webp;base64,QUJD', width: 720, height: 480 }
const artDescription = { name: '海边日出', prompt: 'PRIVATE-scene' }
async function imageTeam(t, renderImage, signal) {
  const fixtureTeam = await fixture(t, { renderImage, signal })
  const { call, spawn } = fixtureTeam
  await call(mike, 'read_brief')
  await call(mike, 'create_plan', { tasks: [alexTask] })
  spawn([alex])
  const claim = await call(alex, 'take_task', { role: 'alex' })
  assert.match(claim, /generate_image/)
  assert.match(claim, /generate_scene/)
  assert.doesNotMatch(claim, /WINTER_SKY|冬夜雪村/)
  return fixtureTeam
}

test('authorized agent receives generated pixels; team reads short references and delivers the same complete asset', async (t) => {
  const calls = []
  const { call, deny, steps, drafts, team, send } = await imageTeam(t, async (prompt, budget, signal) => {
    calls.push({ prompt, budget, signal })
    return sampleImage
  })
  await deny(mike, 'generate_image', artDescription)
  await deny(emma, 'generate_image', artDescription)
  await deny(alex, 'generate_image', { ...artDescription, path: 'private' })
  await deny(alex, 'generate_image', { ...artDescription, name: '/tmp/PRIVATE' })
  assert.equal(calls.length, 0)
  const response = await send({
    _meta: { threadId: alex },
    name: 'generate_image',
    arguments: artDescription,
  })
  assert.equal(response.isError, false)
  assert.match(response.content[0].text, /\{\{image-1\}\}/)
  assert.deepEqual(response.content[1], { type: 'image', mimeType: 'image/webp', data: 'QUJD' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].prompt, artDescription.prompt)
  assert.ok(calls[0].signal instanceof AbortSignal)
  const events = steps.filter((s) => s.kind === 'image')
  assert.deepEqual(
    events.map((s) => s.status),
    ['running', 'done'],
  )
  assert.equal(events[0].id, events[1].id)
  assert.equal(events[0].image.src, undefined)
  assert.equal(events[1].image.src, sampleImage.src)
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE/)
  await call(alex, 'write_page', { html: page })
  await call(alex, 'check_page')
  await deny(alex, 'submit_work', { summary: delivered })
  const tagged = page.replace('<body>', '<body><img src="{{image-1}}">')
  await call(alex, 'write_page', { html: tagged })
  await call(alex, 'check_page')
  await call(alex, 'submit_work', { summary: delivered })
  await deny(alex, 'generate_image', artDescription)
  assert.deepEqual(drafts, [tagged.replace('{{image-1}}', sampleImage.src)])
  assert.equal(await call(mike, 'read_page'), tagged)
  await call(mike, 'submit_work', { summary: reviewed })
  team.accept({ type: 'turn.completed' })
  assert.ok(team.finish(false))
})

test('image failures are sanitized, never retried by the service and bounded per run', async (t) => {
  let count = 0
  const { deny, steps, call } = await imageTeam(t, async () => {
    count++
    if (count === 1) throw Error('PRIVATE diagnostic path')
    return { ...sampleImage, src: 'https://invalid.example/PRIVATE' }
  })
  for (let i = 0; i < 3; i++) {
    const response = await deny(alex, 'generate_image', artDescription)
    assert.doesNotMatch(response, /PRIVATE/)
  }
  assert.equal(count, 2)
  assert.deepEqual(
    steps.filter((s) => s.kind === 'image').map((s) => s.status),
    ['running', 'failed', 'running', 'failed'],
  )
  assert.doesNotMatch(JSON.stringify(steps), /PRIVATE/)
  await deny(alex, 'write_page', { html: page.replace('<body>', '<body><img src="{{image-1}}">') })
  await call(alex, 'write_page', { html: page })
  await call(alex, 'check_page')
  await call(alex, 'submit_work', { summary: delivered })
})

test('aborting a team interrupts its image worker and cannot publish late pixels', async (t) => {
  const stop = new AbortController()
  const called = Promise.withResolvers()
  const { deny, steps } = await imageTeam(
    t,
    async (_prompt, _budget, signal) => {
      called.resolve()
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
      return sampleImage
    },
    stop.signal,
  )
  const pending = deny(alex, 'generate_image', artDescription)
  await called.promise
  stop.abort()
  await pending
  const art = steps.filter((s) => s.kind === 'image')
  assert.deepEqual(
    art.map((s) => s.status),
    ['running', 'cancelled'],
  )
  assert.ok(art.every((s) => !s.image.src))
})

const scene = {
  style: '暖光立体插画',
  background: '薄暮雪村',
  props: ['红礼盒', '蓝礼盒', '绿礼盒'],
  prizes: ['围巾', '糖果', '铃铛', '雪人', '小熊', '姜饼'],
}
const sceneLayers = ['background', 'props', 'prizes']
const separate = {
  ...scene,
  parts: 'separate-lids',
  props: ['绯红与金缎带', '靛蓝与银缎带', '松绿与红缎带'],
}
const separateLayers = ['background', 'boxes', 'lids', 'prizes']
const pixels = {
  background: sampleImage,
  props: { src: 'data:image/webp;base64,REVG', width: 300, height: 100 },
  boxes: {
    src: 'data:image/webp;base64,SktM',
    width: 360,
    height: 120,
    frames: [
      { x: 0.05, y: 0.18, width: 0.9, height: 0.64 },
      { x: 0.12, y: 0.05, width: 0.75, height: 0.9 },
      { x: 0.05, y: 0.13, width: 0.9, height: 0.73 },
    ],
  },
  lids: {
    src: 'data:image/webp;base64,TU5P',
    width: 240,
    height: 80,
    frames: [
      { x: 0.05, y: 0.28, width: 0.9, height: 0.43 },
      { x: 0.05, y: 0.2, width: 0.9, height: 0.6 },
      { x: 0.05, y: 0.32, width: 0.9, height: 0.36 },
    ],
  },
  prizes: { src: 'data:image/webp;base64,R0hJ', width: 300, height: 200 },
}
const withImages = (...sources) =>
  page.replace('<body>', '<body>' + sources.map((src) => '<img src="' + src + '">').join(''))

test('a split scene expands its own centre in parallel, exposing only the finished four layers', async (t) => {
  const png = (width, background) =>
    sharp({ create: { width, height: 90, channels: 3, background } })
      .png()
      .toBuffer()
  const center = await png(160, '#283956')
  const panel = await png(135, '#476598')
  const pending = Promise.withResolvers()
  const refs = []
  const request = async (prompt, signal, layer, ref) => {
    signal.throwIfAborted()
    if (!ref) return center
    refs.push({ prompt, layer, ref })
    if (refs.length === 2) pending.resolve()
    await pending.promise
    return panel
  }
  const { steps, send } = await imageTeam(t, async (prompt, budget, signal, spec, panorama) => {
    if (spec.layer === 'background') return generateImage(prompt, budget, signal, spec, panorama, request)
    assert.equal(panorama, undefined)
    return pixels[spec.layer]
  })
  const reply = await send({ _meta: { threadId: alex }, name: 'generate_scene', arguments: separate })
  assert.equal(reply.isError, false)
  assert.equal(reply.content.filter((c) => c.type === 'image').length, 4)
  assert.equal(refs.length, 2)
  assert.deepEqual(
    refs.map((r) => r.layer.side),
    ['left', 'right'],
  )
  assert.notDeepEqual(refs[0].ref, refs[1].ref)
  for (const { prompt, layer, ref } of refs) {
    assert.ok(prompt.includes(separate.style))
    assert.match(artRequest(prompt, layer), /IMAGE EDIT/)
    assert.equal((await sharp(ref).metadata()).width, 135)
  }
  const done = steps.filter((s) => s.status === 'done')
  const image = done.find((s) => s.image?.layer === 'background')
  assert.deepEqual([image.image.width, image.image.height], [320, 90])
  assert.match(image.detail, /32∶9/)
  assert.match(image.image.src, /^data:image\/png;base64,/)
  const preview = reply.content.find((c) => c.type === 'image')
  assert.equal(preview.mimeType, 'image/webp')
  assert.ok(!JSON.stringify(reply).includes(image.image.src.split(',')[1]))
  assert.deepEqual(
    done.filter((s) => s.kind === 'tool').map((s) => s.title),
    ['向左扩图', '向右扩图', '合成全景背景'],
  )
  assert.doesNotMatch(JSON.stringify(steps), /808080|reference\.png|visualBrief/)
})

test('failed outpainting reports the retained centre and never publishes half a panorama', async (t) => {
  const center = await sharp({ create: { width: 160, height: 90, channels: 3, background: '#283956' } })
    .png()
    .toBuffer()
  const { steps, send } = await imageTeam(t, (prompt, budget, signal, spec, panorama) => {
    if (spec.layer !== 'background') return pixels[spec.layer]
    return generateImage(prompt, budget, signal, spec, panorama, async (_prompt, _signal, layer, ref) => {
      if (layer.side === 'left') throw Error('PRIVATE job')
      return ref || center
    })
  })
  const reply = await send({ _meta: { threadId: alex }, name: 'generate_scene', arguments: separate })
  assert.equal(reply.isError, false)
  const background = steps.find((s) => s.status === 'done' && s.image?.layer === 'background')
  assert.equal(background.image.width, 160)
  assert.match(background.detail, /保留中央原图/)
  assert.ok(steps.some((s) => s.title === '向左扩图' && s.status === 'failed'))
  assert.ok(!steps.some((s) => s.title === '合成全景背景'))
  assert.doesNotMatch(JSON.stringify([steps, reply]), /PRIVATE job/)
})

// Keep every worker pending until the test explicitly settles its layer.
// A serial implementation must fail the concurrency assertion, never hang teardown.
async function startScene(t, { verified = false, request = scene, layers = sceneLayers } = {}) {
  const gates = Object.fromEntries(layers.map((key) => [key, Promise.withResolvers()]))
  const started = Promise.withResolvers()
  const controller = new AbortController()
  const calls = []
  const fixture = await imageTeam(
    t,
    (prompt, budget, signal, spec) => {
      calls.push({ prompt, budget, signal, spec })
      started.resolve()
      return gates[spec.layer].promise
    },
    controller.signal,
  )
  if (verified) {
    await fixture.call(alex, 'write_page', { html: page })
    await fixture.call(alex, 'check_page')
  }
  const response = fixture.send({ _meta: { threadId: alex }, name: 'generate_scene', arguments: request })
  await Promise.race([started.promise, response])
  await new Promise((resolve) => setImmediate(resolve))
  if (calls.length !== layers.length) {
    const count = calls.length
    for (const key of layers) gates[key].resolve(pixels[key])
    await response
    assert.equal(count, layers.length, 'All workers must start before any image is returned')
  }
  return { ...fixture, response, controller, calls, gates }
}

test('scene generation binds out-of-order completions to their original layer and page slots', async (t) => {
  const { calls, gates, response, steps, call, deny, drafts, team } = await startScene(t)
  for (const key of ['prizes', 'background', 'props']) {
    gates[key].resolve(pixels[key])
    await new Promise((resolve) => setImmediate(resolve))
  }
  const reply = await response
  assert.equal(reply.isError, false)
  assert.deepEqual(
    reply.content.filter((part) => part.type === 'image').map((part) => part.data),
    sceneLayers.map((key) => pixels[key].src.split(',')[1]),
  )
  assert.ok(calls.every(({ prompt, budget }) => prompt.includes(scene.style) && budget > 0))
  assert.ok(calls.reduce((sum, job) => sum + job.budget, 0) < MAX_HTML)
  const events = steps.filter((s) => s.kind === 'image')
  assert.equal(events.length, 6)
  const running = events.filter((s) => s.status === 'running')
  const done = events.filter((s) => s.status === 'done')
  assert.deepEqual(
    done.map((s) => s.image.layer),
    ['prizes', 'background', 'props'],
  )
  for (const [i, key] of sceneLayers.entries()) {
    const job = calls.find((c) => c.spec.layer === key)
    const start = running.find((s) => s.image.layer === key)
    const finish = done.find((s) => s.image.layer === key)
    assert.equal(start.actor, 'alex')
    assert.equal(start.image.id, 'image-' + (i + 1))
    assert.match(start.image.name, /\S/)
    assert.equal(start.image.src, undefined)
    assert.equal(start.image.width, undefined)
    assert.equal(start.image.height, undefined)
    assert.equal(finish.id, start.id)
    assert.deepEqual(finish.image, { ...start.image, ...pixels[key] })
    if (key !== 'background') {
      const grid = [3, key === 'props' ? 1 : 2]
      assert.deepEqual([job.spec.columns, job.spec.rows], grid)
      assert.deepEqual([start.image.columns, start.image.rows], grid)
      for (const item of scene[key]) assert.ok(job.prompt.includes(item))
    } else assert.ok(job.prompt.includes(scene.background))
  }
  await deny(alex, 'generate_image', artDescription)
  await deny(alex, 'generate_scene', scene)
  assert.equal(calls.length, 3)
  const first = '{{image-1}}',
    second = '{{image-2}}',
    third = '{{image-3}}'
  await call(alex, 'write_page', { html: withImages(first, third) })
  await call(alex, 'check_page')
  await deny(alex, 'submit_work', { summary: delivered })
  assert.deepEqual(drafts, [])
  const document = withImages(second, third, first)
  await call(alex, 'write_page', { html: document })
  await call(alex, 'check_page')
  await call(alex, 'submit_work', { summary: delivered })
  assert.deepEqual(drafts, [withImages(pixels.props.src, pixels.prizes.src, pixels.background.src)])
  assert.equal(await call(mike, 'read_page'), document)
  await call(mike, 'submit_work', { summary: reviewed })
  team.accept({ type: 'turn.completed' })
  assert.equal(team.finish(false), true)
})

test('separate lids keep their box order across four parallel renders, review and a later edit', async (t) => {
  const { calls, gates, response, steps, call, deny, drafts, team } = await startScene(t, {
    request: separate,
    layers: separateLayers,
  })
  for (const layer of ['lids', 'prizes', 'background', 'boxes']) {
    gates[layer].resolve(pixels[layer])
    await new Promise((resolve) => setImmediate(resolve))
  }
  const reply = await response
  assert.equal(reply.isError, false)
  assert.deepEqual(
    calls.map(({ spec }) => spec.layer),
    separateLayers,
  )
  assert.ok(calls.every(({ prompt, budget }) => prompt.includes(separate.style) && budget > 0))
  assert.ok(calls.reduce((sum, job) => sum + job.budget, 0) < MAX_HTML)
  const [, boxes, lids] = calls
  assert.notEqual(boxes.prompt, lids.prompt)
  for (const { spec, prompt } of [boxes, lids]) {
    assert.deepEqual([spec.columns, spec.rows], [separate.props.length, 1])
    const offsets = separate.props.map((item) => prompt.indexOf(item))
    assert.ok(offsets.every((offset, i) => offset >= 0 && (!i || offset > offsets[i - 1])))
  }
  const ready = steps.filter((s) => s.kind === 'image' && s.status === 'done')
  assert.deepEqual(
    ready.map((s) => s.image.layer),
    ['lids', 'prizes', 'background', 'boxes'],
  )
  const images = reply.content.filter((part) => part.type === 'image')
  assert.equal(images.length, 4)
  const pairs = pixels.boxes.frames.map((body, i) => pairPlacement(body, pixels.lids.frames[i]))
  assert.ok(reply.content.some((part) => part.text?.includes(JSON.stringify(pairs))))
  for (const [i, layer] of separateLayers.entries()) {
    const { image } = ready.find((s) => s.image.layer === layer)
    assert.equal(image.id, 'image-' + (i + 1))
    assert.equal(image.src, pixels[layer].src)
    assert.equal(images[i].data, image.src.split(',')[1])
  }
  await deny(alex, 'generate_scene', separate)
  await deny(alex, 'generate_scene', scene)
  await deny(alex, 'generate_image', artDescription)
  assert.equal(calls.length, 4)

  // Four tags are insufficient when either the body or the lid is reused twice.
  const [back, body, top, prize] = separateLayers.map((_, i) => '{{image-' + (i + 1) + '}}')
  for (const duplicate of [body, top]) {
    await call(alex, 'write_page', { html: withImages(back, duplicate, duplicate, prize) })
    await call(alex, 'check_page')
    await deny(alex, 'submit_work', { summary: delivered })
  }
  assert.deepEqual(drafts, [])
  const document = withImages(body, top, back, prize)
  await call(alex, 'write_page', { html: document })
  await call(alex, 'check_page')
  await call(alex, 'submit_work', { summary: delivered })
  assert.equal(await call(mike, 'read_page'), document)
  await call(mike, 'submit_work', { summary: reviewed })
  team.accept({ type: 'turn.completed' })
  assert.equal(team.finish(false), true)
  const previous = withImages(pixels.boxes.src, pixels.lids.src, pixels.background.src, pixels.prizes.src)
  assert.deepEqual(drafts, [previous])

  // A new session numbers images in the saved DOM order. A text-only change
  // must keep both parts and their original bytes without regenerating any.
  const next = await fixture(t, { previous, renderImage: () => assert.fail('unexpected render') })
  await next.call(mike, 'read_brief')
  await next.call(mike, 'create_plan', { tasks: [alexTask] })
  next.spawn([alex])
  await next.call(alex, 'take_task', { role: 'alex' })
  assert.equal(await next.call(alex, 'read_page'), withImages(back, body, top, prize))
  await next.call(alex, 'edit_page', { edits: [{ find: '计数', replace: '开盒' }] })
  await next.call(alex, 'check_page')
  await next.call(alex, 'submit_work', { summary: delivered })
  assert.deepEqual(next.drafts, [previous.replace('计数', '开盒')])
  assert.ok(!next.steps.some((s) => s.kind === 'image'))
})

test('different sheet sizes still produce centred lids covering the entire rim inside each button', () => {
  const edges = ({ x, y, width, height }, [left, top, size]) => ({
    left: left + x * size,
    right: left + (x + width) * size,
    top: top + y * size,
    bottom: top + (y + height) * size,
  })
  for (const [i, body] of pixels.boxes.frames.entries()) {
    const cap = pixels.lids.frames[i]
    const placement = pairPlacement(body, cap)
    const box = edges(body, placement.box),
      lid = edges(cap, placement.lid)
    for (const rect of [box, lid]) {
      assert.ok(rect.left >= 0 && rect.top >= 0 && rect.right <= 100 && rect.bottom <= 100)
      assert.ok(Math.abs((rect.left + rect.right) / 2 - 50) < 0.02)
    }
    assert.ok(Math.abs(placement.rim - box.top) < 0.02)
    assert.ok(lid.left < box.left && lid.right > box.right)
    assert.ok(lid.top < box.top && box.top < lid.bottom && lid.bottom < box.bottom)
  }
})

test('a bad lid grid does not invent pairs or renumber the other three successful layers', async (t) => {
  const { send, steps, deny, call, drafts } = await imageTeam(
    t,
    async (_prompt, _budget, _signal, { layer }) => {
      if (layer === 'lids')
        throw Object.assign(Error('PRIVATE provider log'), { code: 'INVALID_SPRITE_LAYOUT' })
      return pixels[layer]
    },
  )
  const reply = await send({ _meta: { threadId: alex }, name: 'generate_scene', arguments: separate })
  assert.equal(reply.isError, false)
  const failed = steps.filter((s) => s.kind === 'image' && s.status === 'failed')
  assert.deepEqual(
    failed.map((s) => s.image.layer),
    ['lids'],
  )
  assert.match(failed[0].detail, /无法可靠分离/)
  const text = reply.content.map((part) => part.text).join('\n')
  assert.doesNotMatch(JSON.stringify([reply, steps]), /PRIVATE/)
  assert.ok(text.includes(failed[0].detail))
  assert.doesNotMatch(text, /"rim":|\{\{image-3\}\}/)
  assert.match(text, /\{\{image-4\}\}/)
  await deny(alex, 'write_page', { html: withImages('{{image-3}}') })
  await call(alex, 'write_page', { html: withImages('{{image-1}}', '{{image-2}}', '{{image-4}}') })
  await call(alex, 'check_page')
  await call(alex, 'submit_work', { summary: delivered })
  assert.deepEqual(drafts, [withImages(pixels.background.src, pixels.boxes.src, pixels.prizes.src)])
})

test('scene input and role failures spend nothing, and a prior single image rules out a scene', async (t) => {
  let calls = 0
  const { deny, call, spawn } = await fixture(t, {
    renderImage: async () => {
      calls++
      return sampleImage
    },
  })
  await call(mike, 'read_brief')
  await call(mike, 'create_plan', { tasks: [emmaTask, alexTask] })
  spawn([emma])
  await call(emma, 'take_task', { role: 'emma' })
  await deny(mike, 'generate_scene', scene)
  await deny(emma, 'generate_scene', scene)
  await call(emma, 'submit_work', { summary: product })
  spawn([alex])
  await deny(alex, 'generate_scene', scene)
  await call(alex, 'take_task', { role: 'alex' })
  for (const invalid of [
    { props: [] },
    { prizes: [] },
    { props: [...scene.props, '第四个'] },
    { prizes: [...scene.prizes, '第七个'] },
    { style: '' },
    { background: '' },
    { props: [1] },
    { prizes: [''] },
    { parts: 'lids' },
    { parts: true },
    { parts: 'separate-lids', lids: scene.props },
    { path: '/tmp/PRIVATE' },
  ])
    await deny(alex, 'generate_scene', { ...scene, ...invalid })
  assert.equal(calls, 0)
  await call(alex, 'generate_image', artDescription)
  await deny(alex, 'generate_scene', scene)
  await deny(alex, 'generate_scene', separate)
  assert.equal(calls, 1)
})

test('one failed scene layer keeps both successful handles and never discloses provider diagnostics', async (t) => {
  const { deny, call, drafts, steps, send } = await imageTeam(
    t,
    async (_prompt, _budget, _signal, { layer }) => {
      if (layer === 'props') throw Error('PRIVATE renderer path')
      return pixels[layer]
    },
  )
  const reply = await send({
    _meta: { threadId: alex },
    name: 'generate_scene',
    arguments: { ...scene, parts: 'whole' },
  })
  assert.equal(reply.isError, false)
  const text = reply.content
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n')
  assert.match(text, /\{\{image-1\}\}/)
  assert.match(text, /\{\{image-3\}\}/)
  assert.doesNotMatch(text, /PRIVATE/)
  assert.equal(reply.content.filter((part) => part.type === 'image').length, 2)
  const failed = steps.filter((step) => step.kind === 'image' && step.status === 'failed')
  assert.equal(failed.length, 1)
  assert.equal(failed[0].image.layer, 'props')
  assert.ok(text.includes(failed[0].image.name))
  assert.equal(failed[0].image.src, undefined)
  assert.doesNotMatch(JSON.stringify(steps), /PRIVATE/)
  await deny(alex, 'generate_scene', scene)
  await deny(alex, 'generate_image', artDescription)
  await deny(alex, 'write_page', { html: withImages('{{image-2}}') })
  await call(alex, 'write_page', { html: withImages('{{image-1}}', '{{image-3}}') })
  await call(alex, 'check_page')
  await call(alex, 'submit_work', { summary: delivered })
  assert.deepEqual(drafts, [withImages(pixels.background.src, pixels.prizes.src)])
})

test('oversized pixels and non-square sprite cells cannot become usable scene assets', async (t) => {
  const { send, deny, steps } = await imageTeam(t, async (_prompt, budget, _signal, { layer }) => {
    if (layer === 'background') return { ...sampleImage, src: sampleImage.src + 'A'.repeat(budget) }
    if (layer === 'props') return { ...pixels.props, width: 303 }
    return { ...pixels.prizes, width: 303, height: 202 }
  })
  const reply = await send({ _meta: { threadId: alex }, name: 'generate_scene', arguments: scene })
  assert.equal(reply.isError, false)
  assert.deepEqual(
    steps.filter((s) => s.kind === 'image' && s.image.src).map((s) => s.image.layer),
    ['prizes'],
  )
  for (const id of [1, 2]) await deny(alex, 'write_page', { html: withImages('{{image-' + id + '}}') })
})

for (const [request, layers] of [
  [scene, sceneLayers],
  [separate, separateLayers],
]) {
  test(`one cancellation interrupts all ${layers.length} scene workers and rejects late images`, async (t) => {
    const { calls, controller, gates, response, steps, team, drafts, deny } = await startScene(t, {
      verified: true,
      request,
      layers,
    })
    controller.abort(Error('PRIVATE client cancellation'))
    for (const key of layers) {
      if (key === 'lids') gates[key].reject(Error('PRIVATE cancelled renderer'))
      else gates[key].resolve(pixels[key])
    }
    const reply = await response
    assert.ok(calls.every(({ signal }) => signal.aborted))
    assert.equal(reply.isError, true)
    assert.ok(!reply.content.some((part) => part.type === 'image'))
    assert.doesNotMatch(JSON.stringify([reply, steps]), /PRIVATE/)
    // The previous successful check must not allow a queued submit after cancellation.
    await deny(alex, 'submit_work', { summary: delivered })
    assert.equal(team.finish(true), false)
    assert.deepEqual(drafts, [])
    const events = steps.filter((s) => s.kind === 'image')
    assert.equal(events.length, layers.length * 2)
    assert.ok(events.every((s) => s.image.src === undefined))
    for (const key of layers) {
      assert.deepEqual(
        events.filter((s) => s.image.layer === key).map((s) => s.status),
        ['running', 'cancelled'],
      )
    }
  })
}
