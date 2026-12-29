import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const worker = fileURLToPath(new URL('../server/page-tools.mjs', import.meta.url))
const brief = '创建一个计数器。\n默认显示 1。'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'forma-worker-'))
  await writeFile(join(dir, 'brief.txt'), brief)
  const child = spawn(process.execPath, [worker, dir])
  const exit = once(child, 'exit')
  t.after(async () => {
    child.stdin.end()
    const [code] = await exit
    await rm(dir, { recursive: true, force: true })
    assert.equal(code, 0)
  })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let number = 0
  async function request(method, params) {
    const id = ++number
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    const message = JSON.parse((await lines.next()).value)
    assert.equal(message.id, id)
    assert.equal(message.jsonrpc, '2.0')
    assert.equal(message.error, undefined)
    return message.result
  }
  const init = await request('initialize', { protocolVersion: '2025-06-18' })
  assert.equal(init.protocolVersion, '2025-06-18')
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  async function call(name, args = {}, expectError = false) {
    const { content, isError } = await request('tools/call', { name, arguments: args })
    assert.equal(isError, expectError)
    assert.equal(content[0].type, 'text')
    return content[0].text
  }
  async function raw(line) {
    child.stdin.write(line + '\n')
    return JSON.parse((await lines.next()).value)
  }
  return { dir, child, request, raw, call }
}

test('stdio MCP publishes the five page tools and atomically edits a single document', async (t) => {
  const { dir, request, call } = await fixture(t)
  assert.deepEqual(await request('ping'), {})
  const { tools } = await request('tools/list')
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['read_brief', 'read_page', 'write_page', 'edit_page', 'check_page'],
  )
  assert.ok(tools.every((tool) => tool.inputSchema.additionalProperties === false))
  assert.equal(await call('read_brief'), brief)
  await call('read_page', {}, true)
  const html = '<button>开始</button>\n<script>let count = 0</script>'
  await call('write_page', { html })
  assert.equal(await call('read_page', { start: 8, length: 2 }), '开始')
  await call('edit_page', {
    edits: [
      { find: '0', replace: '1' },
      { find: '开始', replace: '开始计数' },
    ],
  })
  const edited = html.replace('0', '1').replace('开始', '开始计数')
  assert.equal(await call('read_page'), edited)
  assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), edited)
  assert.deepEqual((await readdir(dir)).sort(), ['brief.txt', 'index.html'])
})

test('bad packets and unsolicited notifications cannot execute tools or end the session', async (t) => {
  const { child, raw, request, call } = await fixture(t)
  assert.equal((await raw('not-json')).error.code, -32700)
  assert.equal((await raw('null')).error.code, -32600)
  assert.equal((await raw('{"jsonrpc":"2.0","id":"id","method":"unsupported"}')).error.code, -32601)
  child.stdin.write(
    '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"write_page","arguments":{"html":"test"}}}\n',
  )
  assert.deepEqual(await request('ping'), {})
  await call('read_page', {}, true)
})

test('stdio MCP rejects unsupported arguments, oversized pages and ambiguous edits without changing the original', async (t) => {
  const { call } = await fixture(t)
  const html = 'item item'
  await call('write_page', { html })
  await call('shell', { command: 'echo' }, true)
  await call('read_brief', { path: '../index.html' }, true)
  await call('read_page', { start: -1 }, true)
  await call('write_page', { html: '汉'.repeat(90000) }, true)
  await call('write_page', { html: 'updated', path: 'brief.txt' }, true)
  await call('edit_page', { edits: [{ find: 'item', replace: 'a' }] }, true)
  await call('edit_page', { edits: [{ find: html, replace: 'b', path: 'brief.txt' }] }, true)
  assert.equal(await call('read_page'), html)
  assert.equal(await call('read_brief'), brief)
})

test('syntax tool checks scripts without evaluating them or returning source and local paths', async (t) => {
  const { call, dir } = await fixture(t)
  await call('write_page', { html: '<script>throw new Error("do not run")</script>' })
  assert.match(await call('check_page'), /通过/)
  await call('write_page', { html: '<script>const PRIVATE_CONTENT = ;</script>' })
  const error = await call('check_page', {}, true)
  assert.doesNotMatch(error, /PRIVATE_CONTENT/)
  assert.equal(error.includes(dir), false)
  await call('write_page', { html: '<script type="application/json">{"n":1}</script>' })
  await call('check_page', {}, true)
})

test('page reads and writes never follow symlinks', { skip: process.platform === 'win32' }, async (t) => {
  const { dir, call } = await fixture(t)
  await symlink('brief.txt', join(dir, 'index.html'))
  await call('read_page', {}, true)
  await call('write_page', { html: '<h1>Demo</h1>' })
  assert.equal(await call('read_brief'), brief)
  assert.equal(await call('read_page'), '<h1>Demo</h1>')
})
