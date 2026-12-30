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
  const scenario = JSON.parse(readFileSync(join(__dirname, 'scenario'), 'utf8'))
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
  const result = typeof scenario === 'string' ? { html: page } : scenario.output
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
  const setScenario = (value) => writeFile(join(root, 'scenario'), JSON.stringify(value))
  await setScenario('success')
  return { setScenario, read: async () => JSON.parse(await readFile(join(root, 'seen'), 'utf8')) }
}

test('new builds require complete HTML and reject edit-only output', async (t) => {
  const { read, setScenario } = await fixture(t)
  const job = { prompt: deskBrief('计数器 加二', false), variant: 'A' }
  assert.equal(await generateDeskPage(job, AbortSignal.timeout(5000)), page)
  const { schema, stdin } = await read()
  assert.deepEqual(stdin, { prompt: job.prompt, previous: '' })
  assert.deepEqual(schema, {
    type: 'object',
    properties: { html: { type: 'string' } },
    required: ['html'],
    additionalProperties: false,
  })
  await setScenario({ output: { edits: [{ before: '本地样例', after: '新版' }] } })
  await assert.rejects(generateDeskPage(job, AbortSignal.timeout(5000)), failure)
})

test('revisions use exact original spans and deliver only the validated merged page', async (t) => {
  const { read, setScenario } = await fixture(t)
  const prompt = deskBrief('每次加二 保留数据', true)
  const title = '旧页面 "\n--remote https://invalid.example'
  const artwork = '<p>' + '雪'.repeat(8192) + '</p>'
  const previous = page.replace('本地样例', title + artwork).replace('"counter",2', '"counter",1')
  const updated = "新版 $& $` $' $$"
  await setScenario({
    output: {
      edits: [
        { before: '"counter",1', after: '"counter",2' },
        { before: title, after: updated },
      ],
    },
  })
  const phases = []
  const result = await generateDeskPage(
    { prompt, previous, variant: 'B' },
    AbortSignal.timeout(5000),
    async (phase) => phases.push(phase),
  )
  assert.equal(
    result,
    page.replace('本地样例', () => updated + artwork),
  )
  assert.deepEqual(phases, ['reading', 'writing', 'checking'])
  const { args, stdin, schema, files, mode, root, secret } = await read()
  assert.equal(secret, undefined)
  assert.equal(mode, 0o500)
  assert.deepEqual(files, [])
  await assert.rejects(access(root), { code: 'ENOENT' })
  assert.deepEqual(stdin, { prompt, previous })
  assert.equal(args.at(-1), '-')
  assert.doesNotMatch(args.join(' '), /每次增加2|旧页面|invalid.example/)
  const instructions = args.find((arg) => arg.startsWith('developer_instructions='))
  assert.match(instructions, /edits/)
  assert.doesNotMatch(instructions, /只输出完整的单文件 HTML|唯一字段 html/)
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
    properties: {
      edits: {
        type: 'array',
        items: {
          type: 'object',
          properties: { before: { type: 'string' }, after: { type: 'string' } },
          required: ['before', 'after'],
          additionalProperties: false,
        },
      },
    },
    required: ['edits'],
    additionalProperties: false,
  })
})

test('rejects malformed, ambiguous or unsafe edits atomically', async (t) => {
  const { read, setScenario } = await fixture(t)
  const previous = page.replace('本地样例', '本地样例 aaa')
  const job = { prompt: deskBrief('改为加二', true), previous, variant: 'A' }
  const edit = { before: '本地样例', after: '新版' }
  const cases = {
    'HTML in place of edits': { html: page.replace('本地样例', '新版') },
    'extra output key': { edits: [edit], private: 'message' },
    'extra edit key': { edits: [{ ...edit, private: 'message' }] },
    'empty array': { edits: [] },
    'wrong edits type': { edits: edit },
    'missing after': { edits: [{ before: '本地样例' }] },
    'non-string after': { edits: [{ ...edit, after: 2 }] },
    'empty anchor': { edits: [{ ...edit, before: '' }] },
    'missing anchor': { edits: [edit, { before: 'missing', after: '内容' }] },
    'anchor introduced by prior edit': { edits: [edit, { before: '新版', after: '改写' }] },
    'overlapping occurrences': { edits: [{ before: 'aa', after: 'b' }] },
    'overlapping spans': { edits: [edit, { before: '样例', after: '新示例' }] },
    'unchanged result': { edits: [{ ...edit, after: edit.before }] },
    'invalid script': { edits: [{ before: 'setItem', after: 'setItem(' }] },
    'path across adjacent edits': {
      edits: [
        { before: '本地', after: '/Us' },
        { before: '样例', after: 'ers/test/private' },
      ],
    },
    'embedded NUL': { edits: [{ ...edit, after: 'a\0b' }] },
    'lone surrogate': { edits: [{ ...edit, after: '\uD800' }] },
    'merged page exceeds UTF-8 limit': { edits: [{ ...edit, after: '雪'.repeat(21840) }] },
  }
  for (const [name, output] of Object.entries(cases)) {
    await setScenario({ output })
    await assert.rejects(generateDeskPage(job, AbortSignal.timeout(5000)), failure, name)
    await assert.rejects(access((await read()).root), { code: 'ENOENT' })
  }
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
  ]) {
    const phases = []
    await setScenario(scenario)
    const prompt = deskBrief('计数器 加二', false)
    await assert.rejects(
      generateDeskPage({ prompt, variant: 'A' }, AbortSignal.timeout(5000), (phase) => phases.push(phase)),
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
