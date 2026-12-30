import test from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { tmpdir } from 'node:os'
import { deskBrief } from '../src/desk-brief.mjs'
import { generateDeskPage } from '../server/desk-generate.mjs'

const page =
  '<!doctype html><html><body>本地样例<script>localStorage.setItem("counter",2)</script></body></html>'
const failure = { message: '未能完成网页生成。' }

function fakeCodex() {
  const { readFileSync, readdirSync, statSync, writeFileSync } = require('node:fs')
  const { join, dirname } = require('node:path')
  const args = process.argv.slice(2)
  const stdin = JSON.parse(readFileSync(0, 'utf8'))
  const scenario = readFileSync(join(__dirname, 'scenario'), 'utf8')
  const schemaPath = args[args.indexOf('--output-schema') + 1]
  const record = {
    args,
    stdin,
    schema: JSON.parse(readFileSync(schemaPath, 'utf8')),
    files: readdirSync('.'),
    mode: statSync('.').mode & 0o777,
    root: dirname(process.cwd()),
    secret: process.env.FORMA_DESK_TEST_SECRET,
  }
  writeFileSync(join(__dirname, 'seen'), JSON.stringify(record))
  function emit(event) {
    console.log(JSON.stringify(event))
  }
  function item(type, text, phase) {
    emit({ type: 'item.completed', item: { type, text, phase } })
  }
  emit({ type: 'thread.started', thread_id: 'private' })
  emit({ type: 'turn.started' })
  emit({ type: 'error', message: 'private transport log' })
  item('error', 'private transport log')
  item('reasoning', 'private data')
  item('agent_message', 'private commentary', 'commentary')
  if (scenario === 'tool') item('mcp_tool_call', 'untrusted')
  if (scenario === 'broken') console.log('unexpected private text')
  if (scenario === 'exit') process.exitCode = 1
  const result = { html: page }
  if (scenario === 'large') result.html = page.replace('本地样例', '大'.repeat(22000))
  if (scenario === 'path') result.html = page.replace('本地样例', '/Users/test/secret')
  if (scenario === 'invalid') result.html = page.replace('localStorage', 'storage')
  if (scenario === 'extra') result.message = 'private logs'
  if (scenario !== 'missing') item('agent_message', JSON.stringify(result), 'final_answer')
  if (scenario === 'duplicate') item('agent_message', JSON.stringify(result), 'final_answer')
  if (scenario !== 'incomplete') emit({ type: 'turn.completed' })
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'desk-cli-test-'))
  const { PATH, FORMA_DESK_TEST_SECRET } = process.env
  t.after(async () => {
    process.env.PATH = PATH
    if (FORMA_DESK_TEST_SECRET === undefined) delete process.env.FORMA_DESK_TEST_SECRET
    else process.env.FORMA_DESK_TEST_SECRET = FORMA_DESK_TEST_SECRET
    await rm(root, { recursive: true, force: true })
  })
  await writeFile(
    join(root, 'codex'),
    '#!/usr/bin/env node\nconst page=' + JSON.stringify(page) + ';(' + fakeCodex.toString() + ')()',
    { mode: 0o700 },
  )
  process.env.PATH = root + delimiter + PATH
  process.env.FORMA_DESK_TEST_SECRET = 'private'
  const setScenario = (name) => writeFile(join(root, 'scenario'), name)
  await setScenario('success')
  return { setScenario, read: async () => JSON.parse(await readFile(join(root, 'seen'), 'utf8')) }
}

test('local recipes and pages stay in JSON stdin and only validated HTML returns', async (t) => {
  const { read } = await fixture(t)
  const prompt = deskBrief('每次加二 保留数据', true)
  const previous = page.replace('本地样例', '旧页面 "\n--remote https://invalid.example')
  const phases = []
  const result = await generateDeskPage(
    { prompt, previous, variant: 'B' },
    AbortSignal.timeout(5000),
    async (phase) => phases.push(phase),
  )
  assert.equal(result, page)
  assert.deepEqual(phases, ['reading', 'writing', 'checking'])
  const { args, stdin, schema, files, mode, root, secret } = await read()
  assert.equal(secret, undefined)
  assert.equal(mode, 0o500)
  assert.deepEqual(files, [])
  await assert.rejects(access(root), { code: 'ENOENT' })
  assert.deepEqual(stdin, { prompt, previous })
  assert.equal(args.at(-1), '-')
  assert.doesNotMatch(args.join(' '), /每次增加2|旧页面|invalid.example/)
  for (const option of [
    '--ephemeral',
    '--ignore-user-config',
    '--no-subagents',
    '--no-read-memories',
    '--ignore-rules',
    'mcp_servers={}',
    'project_doc_max_bytes=0',
  ])
    assert.ok(args.includes(option))
  for (const [option, value] of [
    ['--ask-for-approval', 'never'],
    ['--sandbox', 'read-only'],
    ['--web-search', 'disabled'],
  ])
    assert.equal(args[args.indexOf(option) + 1], value)
  const disabled = args.filter((_, index) => args[index - 1] === '--disable')
  for (const name of [
    'shell_tool',
    'unified_exec',
    'apps',
    'plugins',
    'browser_use',
    'computer_use',
    'code_mode',
    'image_generation',
    'view_image',
    'multi_agent_v2',
    'hooks',
  ])
    assert.ok(disabled.includes(name))
  assert.deepEqual(schema, {
    type: 'object',
    properties: { html: { type: 'string' } },
    required: ['html'],
    additionalProperties: false,
  })
})

test('rejects tool activity, invalid responses and failed runs without exposing private output', async (t) => {
  const { read, setScenario } = await fixture(t)
  for (const scenario of [
    'tool',
    'broken',
    'exit',
    'large',
    'path',
    'invalid',
    'extra',
    'missing',
    'duplicate',
    'incomplete',
    'unchanged',
  ]) {
    const phases = []
    await setScenario(scenario)
    const previous = scenario === 'unchanged' ? page : ''
    const prompt = deskBrief('计数器 加二', !!previous)
    await assert.rejects(
      generateDeskPage({ prompt, previous, variant: 'A' }, AbortSignal.timeout(5000), (phase) =>
        phases.push(phase),
      ),
      failure,
    )
    await assert.rejects(access((await read()).root), { code: 'ENOENT' })
    if (scenario === 'tool') assert.deepEqual(phases, ['reading', 'writing'])
  }
})

test('invalid input and cancellation do not launch the CLI', async (t) => {
  const { read } = await fixture(t)
  const base = { prompt: deskBrief('计数器 加一', false), variant: 'A' }
  for (const input of [
    { variant: 'C' },
    { prompt: ' ' },
    { prompt: 'x'.repeat(4001) },
    { prompt: base.prompt + '；--remote https://invalid.example' },
    { previous: page },
    { previous: null },
    { prompt: deskBrief('加二', true), previous: 'invalid' },
  ]) {
    await assert.rejects(generateDeskPage({ ...base, ...input }, AbortSignal.timeout(5000)), failure)
  }
  const controller = new AbortController()
  await assert.rejects(
    generateDeskPage(base, controller.signal, (phase) => {
      if (phase === 'writing') controller.abort(Error('private reason'))
    }),
    { name: 'AbortError', message: '生成已取消。' },
  )
  await assert.rejects(read(), { code: 'ENOENT' })
})
