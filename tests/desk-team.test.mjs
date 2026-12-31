import test from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, delimiter } from 'node:path'
import sharp from 'sharp'
import { checkDeskTool } from '../server/desk-flags.mjs'
import { MAX_HTML } from '../src/limits.mjs'
import { generateDeskTeam } from '../server/desk-team.mjs'
import { collectImages } from '../server/page-art.mjs'

const build = { prompt: '帮我做一个圣诞互动抽奖小游戏', variant: 'A' }
const edit = {
  prompt: '改成四个礼盒，开奖时加彩带特效，保留已有中奖历史，优化手机布局',
  variant: 'B',
}
const denied = { message: '未能完成团队生成。' }

// Only the CLI is replaced. Its children connect to the actual per-job
// channel and the isolated image process reads only its own generated file.
async function fixtureCli(channel) {
  const fs = require('node:fs')
  const { join } = require('node:path')
  const { randomUUID } = require('node:crypto')
  const { setTimeout: wait } = require('node:timers/promises')
  const assert = require('node:assert/strict')
  const args = process.argv.slice(2)
  const input = fs.readFileSync(0, 'utf8')
  const config = args.find((x) => x.startsWith('mcp_servers.forma='))
  const emit = (event) => console.log(JSON.stringify(event))
  const leader = randomUUID(),
    child = randomUUID()
  const privateText = 'PRIVATE token=123 abc@example.com'
  fs.appendFileSync(
    join(__dirname, 'requests'),
    JSON.stringify({ args, root: process.cwd(), leader, child, secret: process.env.FORMA_DESK_SECRET }) +
      '\n',
  )
  emit({ type: 'thread.started', thread_id: leader })
  if (fs.existsSync(join(__dirname, 'reject'))) {
    emit({ type: 'item.started', item: { type: 'command_execution', command: privateText } })
    await wait(5000)
    return
  }
  emit({ type: 'item.started', item: { type: 'tool_call', tool: 'exec', input: privateText } })
  if (!config) {
    emit({ type: 'item.started', item: { type: 'image_generation' } })
    const target = join(process.env.CODEX_HOME, 'generated_images', leader)
    fs.mkdirSync(target, { recursive: true })
    const key = args.includes('--image')
      ? 'side'
      : input.includes('BOTTOM HALF ONLY')
        ? 'boxes'
        : input.includes('TOP HALF ONLY')
          ? 'lids'
          : input.includes('sprite sheet')
            ? 'prizes'
            : 'bg'
    fs.copyFileSync(join(__dirname, key), join(target, 'output.png'))
    emit({ type: 'turn.completed' })
    return
  }

  const { forward } = await import(channel)
  const [, cwd, socket] = JSON.parse(config.match(/,args=(\[.*?\]),tool_timeout_sec=/)[1])
  assert.equal(fs.realpathSync(cwd), process.cwd())
  const call = async (threadId, name, data = {}, denied = false) => {
    const packet = { _meta: { threadId }, name, arguments: data }
    // stdout events and Unix socket messages are independent streams.
    let result = await forward(socket, packet)
    for (let i = 0; i < 60 && result.isError && (name === 'read_brief' || name === 'take_task'); i++) {
      await wait(10)
      result = await forward(socket, packet)
    }
    assert.equal(result.isError, denied, name + ' ' + result.content[0].text.slice(0, 150))
    return result.content[0].text
  }
  emit({ type: 'item.completed', item: { type: 'reasoning', text: privateText } })
  emit({ type: 'item.completed', item: { type: 'agent_message', phase: 'commentary', text: privateText } })
  emit({ type: 'item.started', item: { type: 'mcp_tool_call', server: 'forma', tool: 'read_brief' } })
  const brief = await call(leader, 'read_brief')
  const editing = fs.existsSync(join(process.cwd(), 'index.html'))
  const { request } = JSON.parse(brief.split('\n').at(-1))
  assert.ok(!input.includes(request))
  assert.ok(!args.some((arg) => arg.includes(request)))
  await call(leader, 'create_plan', {
    tasks: [{ actor: 'alex', title: privateText, description: privateText }],
  })
  emit({ type: 'item.started', item: { type: 'tool_call', tool: 'collaborationspawn_agent' } })
  emit({
    type: 'item.completed',
    item: {
      type: 'collab_tool_call',
      tool: 'spawn_agent',
      status: 'completed',
      sender_thread_id: leader,
      receiver_thread_ids: [child],
      prompt: privateText,
    },
  })
  const guide = await call(child, 'take_task', { role: 'alex' })
  emit({ type: 'item.started', item: { type: 'tool_call', tool: 'collaborationwait_agent' } })
  assert.match(guide, /localStorage/)
  assert.ok(guide.includes(JSON.stringify({ request })))
  await call(child, 'write_design', { description: privateText })
  const scene = {
    style: privateText,
    background: 'sky',
    props: ['red', 'green', 'blue'],
    prizes: ['a', 'b', 'c', 'd', 'e', 'f'],
  }
  if (request.includes('EXACT_TEXT')) {
    assert.equal(request, fs.readFileSync(join(__dirname, 'expected'), 'utf8'))
    assert.match(guide, /ReactDOM/)
    assert.doesNotMatch(guide, /2048|礼盒|禁止框架/)
    if (editing) {
      const prior = await call(child, 'read_page')
      assert.doesNotMatch(prior, /data-forma-react/)
      await call(child, 'edit_page', { edits: [{ find: 'Station1', replace: 'Station2' }] })
    } else {
      const html =
        '<!doctype html><html><body><main></main><script>const h=React.createElement;ReactDOM.createRoot(document.querySelector("main")).render(h("b",null,localStorage.getItem("name")||"Station1"))</script></body></html>'
      await call(child, 'write_page', { html: html.replace('Station1', 'test@example.org') })
      assert.match(await call(child, 'check_page', {}, true), /邮箱/)
      await call(child, 'write_page', { html })
    }
  } else if (editing) {
    await call(child, 'generate_image', { name: 'art', prompt: 'sample' }, true)
    assert.match(guide, /只使用现有图片/)
    await call(child, 'generate_scene', scene, true)
    const page = await call(child, 'read_page')
    assert.doesNotMatch(page, /base64/)
    assert.match(page, /\{\{image-4\}\}/)
    await call(child, 'edit_page', { edits: [{ find: 'v1', replace: 'v2' }] })
  } else {
    assert.match(guide, /separate-lids/)
    await call(child, 'generate_image', { name: 'art', prompt: 'sample' }, true)
    await call(child, 'write_page', { html: 'invalid' }, true)
    await call(child, 'generate_scene', scene, true)
    await call(child, 'generate_scene', { ...scene, parts: 'separate-lids' })
    const art = [1, 2, 3, 4].map((i) => '<img src="{{image-' + i + '}}">').join('')
    const html =
      '<!doctype html><html><body>v1' +
      art +
      '<script>localStorage.getItem("history")</script></body></html>\n'
    await call(child, 'write_page', { html })
  }
  await call(child, 'check_page')
  await call(child, 'read_page')
  await call(child, 'submit_work', { summary: privateText })
  await call(leader, 'read_page')
  await call(leader, 'submit_work', { summary: privateText })
  emit({ type: 'turn.completed' })
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'desk-team-test-'))
  const old = {
    PATH: process.env.PATH,
    CODEX_HOME: process.env.CODEX_HOME,
    FORMA_DESK_SECRET: process.env.FORMA_DESK_SECRET,
  }
  t.after(async () => {
    for (const [k, v] of Object.entries(old))
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    await rm(root, { recursive: true, force: true })
  })
  const src =
    '#!/usr/bin/env node\n(' +
    fixtureCli.toString() +
    ')(' +
    JSON.stringify(new URL('../server/team-channel.mjs', import.meta.url).href) +
    ').catch(e=>{require("node:fs").writeFileSync(__dirname+"/failure",String(e.stack)); process.exitCode=1})'
  await writeFile(join(root, 'codex'), src, { mode: 0o700 })
  process.env.PATH = root + delimiter + process.env.PATH
  process.env.CODEX_HOME = root
  process.env.FORMA_DESK_SECRET = 'PRIVATE'
  return root
}

test('remote team refuses malformed, over-limit and cancelled jobs before spawning', async (t) => {
  const root = await fixture(t)
  const previous =
    '<!doctype html><html><body>PAGE<script>localStorage.getItem("history")</script></body></html>'
  for (const job of [
    ...[undefined, {}, '', ' \n', '\u0000', '\ud800', '中'.repeat(4001)].map((prompt) => ({
      ...build,
      prompt,
    })),
    { ...build, recipient: 'toString' },
    { ...build, variant: 'B ' },
    { ...edit, previous: previous.replace('PAGE', '/Users/private/secret') },
    { ...edit, previous: previous.replace('PAGE', 'a'.repeat(MAX_HTML)) },
    { ...edit, previous: 'unverified' },
  ])
    await assert.rejects(generateDeskTeam(job, AbortSignal.timeout(1000)), denied)
  await assert.rejects(generateDeskTeam(build, AbortSignal.abort()), { name: 'AbortError' })
  await assert.rejects(access(join(root, 'requests')), { code: 'ENOENT' })
})

test('freeform team builds and edits preserve the exact request privately, without a product recipe', async (t) => {
  const root = await fixture(t)
  const steps = []
  async function submit(prompt, previous) {
    await writeFile(join(root, 'expected'), prompt)
    return generateDeskTeam(
      { prompt, previous, variant: 'A' },
      AbortSignal.timeout(8500),
      undefined,
      (step) => steps.push(step),
    ).catch(async (err) => {
      const failure = await readFile(join(root, 'failure'), 'utf8').catch(() => null)
      if (failure) assert.fail(failure)
      throw err
    })
  }
  const first = await submit(
    '用 React 做一个观测站星轨记录工具 EXACT_TEXT\n保留字段名「星等」与 "月光"；Δ ≥ ３。',
  )
  assert.match(first, /<script data-forma-react>/)
  const second = await submit('EXACT_TEXT\n在星等旁显示观测站编号，保留状态。', first)
  assert.equal(second, first.replace('Station1', 'Station2'))
  assert.doesNotMatch(JSON.stringify(steps), /EXACT_TEXT|星轨|星等|PRIVATE|Station1|Station2/)
  for (const item of [
    { type: 'tool_call', tool: 'external' },
    { type: 'unknown_tool_call' },
    { type: 'mcp_tool_call', server: 'other' },
  ])
    assert.throws(() => checkDeskTool({ item }, 'team'))
})

test('unexpected command events stop the CLI and do not expose commands or model text', async (t) => {
  const root = await fixture(t)
  await writeFile(join(root, 'reject'), '')
  const steps = []
  await assert.rejects(
    generateDeskTeam(build, AbortSignal.timeout(4000), undefined, (step) => steps.push(step)),
    denied,
  )
  assert.ok(steps.some((x) => x.kind === 'session'))
  assert.doesNotMatch(JSON.stringify(steps), /PRIVATE|token=|example\.com/)
  const { root: cwd } = JSON.parse(await readFile(join(root, 'requests'), 'utf8'))
  await assert.rejects(access(cwd), { code: 'ENOENT' })
})

test('invited CLI goes through real team tools, four layers, two wings and an image-preserving edit', async (t) => {
  const root = await fixture(t)
  for (const [name, width] of [
    ['bg', 160],
    ['side', 135],
  ])
    await sharp({ create: { width, height: 90, channels: 3, background: '#283956' } })
      .png()
      .toFile(join(root, name))
  for (const [name, color, rows] of [
    ['boxes', 'red', 1],
    ['lids', 'blue', 1],
    ['prizes', 'green', 2],
  ]) {
    const tiles = Array.from({ length: 3 * rows }, (_, i) => ({
      left: (i % 3) * 60 + 10,
      top: Math.floor(i / 3) * 60 + 10,
      input: { create: { width: 40, height: 40, channels: 4, background: color } },
    }))
    await sharp({ create: { width: 180, height: 60 * rows, channels: 4, background: '#0000' } })
      .composite(tiles)
      .png()
      .toFile(join(root, name))
  }
  const steps = [],
    phases = []
  const run = (job) =>
    generateDeskTeam(
      job,
      AbortSignal.timeout(10000),
      (phase) => phases.push(phase),
      (step) => steps.push(step),
    ).catch(async (error) => {
      const failure = await readFile(join(root, 'failure'), 'utf8').catch(() => null)
      if (failure) assert.fail(failure)
      throw error
    })
  const html = await run(build)
  const previous = html.replace('v1', 'v1' + '雪'.repeat(24000))
  const updated = await run({ ...edit, previous })
  assert.equal(updated, previous.replace('v1', 'v2'))
  assert.equal(collectImages(updated).size, 4)
  assert.deepEqual(phases, ['reading', 'writing', 'checking', 'reading', 'writing', 'checking'])
  const images = steps.filter((s) => s.kind === 'image' && s.status === 'done')
  assert.deepEqual(images.map((s) => s.image.layer).sort(), ['background', 'boxes', 'lids', 'prizes'])
  assert.equal(images.find((s) => s.image.layer === 'background').image.width, 320)
  for (const { image } of images) assert.ok(updated.includes(image.src))
  assert.ok(steps.some((s) => s.title === '编辑文件 index.html' && s.status === 'done'))
  assert.equal(steps.filter((s) => s.handoff).length, 4)
  assert.equal(steps.filter((s) => s.kind === 'delegate' && s.status === 'done').length, 2)
  const log = JSON.stringify(steps)
  assert.doesNotMatch(
    log,
    /PRIVATE|token=|example\.com|history|localStorage|generated_images|\/Users\/|\/tmp\//,
  )
  const records = (await readFile(join(root, 'requests'), 'utf8')).trim().split('\n').map(JSON.parse)
  assert.equal(records.length, 8)
  for (const { args, secret, root, leader, child } of records) {
    assert.equal(secret, undefined)
    assert.ok(!log.includes(leader) && !log.includes(child))
    await assert.rejects(access(root), { code: 'ENOENT' })
    for (const item of [
      '--ignore-user-config',
      '--ignore-rules',
      '--no-read-memories',
      'read-only',
      'mcp_servers={}',
      'project_doc_max_bytes=0',
    ])
      assert.ok(args.includes(item))
    const disabled = args.filter((_, i) => args[i - 1] === '--disable')
    for (const item of [
      'shell_tool',
      'unified_exec',
      'apps',
      'plugins',
      'browser_use',
      'computer_use',
      'view_image',
      'hooks',
      'incremental_exec_tools',
    ])
      assert.ok(disabled.includes(item))
    assert.ok(!disabled.includes('code_mode_host') && !disabled.includes('code_mode'))
    assert.equal(args[args.indexOf('code_mode_host') - 1], '--enable')
    assert.ok(args.includes('approval_policy="never"'))
    if (args.includes('--subagents')) {
      assert.ok(args.includes('agents.max_depth=1') && args.includes('agents.max_threads=4'))
      assert.ok(disabled.includes('image_generation'))
      assert.ok(!disabled.includes('multi_agent_v2'))
    } else {
      assert.ok(args.includes('--no-subagents') && disabled.includes('multi_agent_v2'))
      assert.equal(args[args.indexOf('image_generation') - 1], '--enable')
      assert.ok(!args.some((x) => x.startsWith('mcp_servers.forma=')))
    }
  }
})
