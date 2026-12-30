import { MAX_HTML } from '../src/limits.mjs'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { callPage } from '../server/page-actions.mjs'
import { collectImages, compactPage, materializePage } from '../server/page-art.mjs'

const worker = fileURLToPath(new URL('../server/page-tools.mjs', import.meta.url))
const brief = '创建一个计数器。\n默认显示 1。'

async function fixture(t, previous) {
  const dir = await mkdtemp(join(tmpdir(), 'forma-worker-'))
  await writeFile(join(dir, 'brief.txt'), brief)
  if (previous) await writeFile(join(dir, 'index.html'), previous)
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

test('the CLI edits the short source while the saved document contains only the exact bundled illustration', async (t) => {
  const { call, dir, request } = await fixture(t)
  const image = await readFile(new URL('../src/examples/winter-sky.avif', import.meta.url), 'base64')
  const uri = 'data:image/avif;base64,' + image
  const marker = '{{WINTER_SKY}}'
  const source = [
    '<!doctype html><html><body>',
    '<!-- <img src="{{WINTER_SKY}}"> -->',
    '<img alt="{{WINTER_SKY}}" SRC = \'{{WINTER_SKY}}\'>',
    '<p>冬日游戏</p>',
    '<img src="data:image/avif;base64,AAAA">',
    '<img src="data:image/png;base64,AAAB">',
    '<script>const html=\'<img src="{{WINTER_SKY}}">\'</script>',
    '</body></html>',
  ].join('\n')
  const full = source.replace("SRC = '" + marker + "'", "SRC = '" + uri + "'")
  const info = await request('tools/call', { name: 'write_page', arguments: { html: source } })
  assert.equal(info.structuredContent.illustration, 'winter-sky.avif')
  assert.doesNotMatch(JSON.stringify(info), /base64/)
  const path = join(dir, 'index.html')
  assert.equal(await readFile(path, 'utf8'), full)
  const handles = source.replace('data:image/png;base64,AAAB', '{{image-1}}')
  assert.equal(await call('read_page'), handles)
  assert.equal(await call('read_page', { start: source.indexOf('冬日'), length: 4 }), '冬日游戏')
  await call('edit_page', { edits: [{ find: '冬日游戏', replace: '冬日活动' }] })
  assert.equal(await readFile(path, 'utf8'), full.replace('冬日游戏', '冬日活动'))
  await call('edit_page', {
    edits: [{ find: "SRC = '" + marker + "'", replace: 'src="data:image/png;base64,AACC"' }],
  })
  assert.equal(
    await readFile(path, 'utf8'),
    source
      .replace('冬日游戏', '冬日活动')
      .replace("SRC = '" + marker + "'", 'src="data:image/png;base64,AACC"'),
  )
  // Editing an imported previous version takes the same path, without any in-memory project state.
  await writeFile(path, full)
  assert.equal(await call('read_page'), handles)
  const textOnly = '<code>{{WINTER_SKY}}</code><img src="{{OTHER}}">'
  const written = await request('tools/call', { name: 'write_page', arguments: { html: textOnly } })
  assert.equal(written.structuredContent, undefined)
  assert.equal(await readFile(path, 'utf8'), textOnly)
})

test('solo stdio reuses a team page without returning embedded PNG or WebP bytes or renumbering existing handles', async (t) => {
  const background = 'data:image/png;base64,' + 'QUJD'.repeat(1000000)
  const props = 'data:image/webp;base64,' + 'REVG'.repeat(14000)
  const prizes = 'data:image/webp;base64,' + 'R0hJ'.repeat(12000)
  const template = '<img src="{{image-1}}"><img src="{{image-2}}"><img src="{{image-3}}"><h1>礼盒</h1>'
  const expand = (html) =>
    html
      .replaceAll('{{image-1}}', background)
      .replaceAll('{{image-2}}', props)
      .replaceAll('{{image-3}}', prizes)
  const { dir, call } = await fixture(t, expand(template))
  const source = await call('read_page')
  assert.ok(!source.includes('base64'))
  assert.equal(source, template)
  assert.equal(await call('read_page', { start: template.indexOf('礼盒'), length: 2 }), '礼盒')
  const reordered = '<img src="{{image-3}}"><img src="{{image-1}}"><h1>重选</h1>'
  await call('edit_page', { edits: [{ find: template, replace: reordered }] })
  assert.equal(await call('read_page'), reordered)
  const restored = reordered + '<img src="{{image-2}}">'
  await call('write_page', { html: restored })
  await call('write_page', { html: '<img src="{{image-4}}">' }, true)
  assert.equal(await call('read_page'), restored)
  assert.ok((await readFile(join(dir, 'index.html'), 'utf8')) === expand(restored))
})

test('team image handles round-trip through edits, verification and the next isolated session', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'forma-worker-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const sky = 'data:image/webp;base64,QUJD'
  const box = 'data:image/webp;base64,REVG'
  const images = new Map([
    ['image-1', sky],
    ['image-2', box],
  ])
  const source = [
    '<!doctype html><html><body>',
    '<!-- <img src="data:image/webp;base64,R0hJ"> -->',
    '<img alt="礼物" SRC = \'{{image-2}}\'>',
    '<img src="{{image-1}}"><img src={{image-2}}>',
    '<p>雪夜</p><script>localStorage.getItem("draw")</script>',
    '</body></html>',
  ].join('\r\n')
  const full = source.replaceAll('{{image-2}}', box).replace('{{image-1}}', sky)
  const path = join(dir, 'index.html')
  let verified
  const call = (name, args = {}) =>
    callPage(
      dir,
      { name, arguments: args },
      (html) => {
        verified = html
      },
      images,
    )
  const written = await call('write_page', { html: source })
  assert.equal(written.isError, false)
  assert.doesNotMatch(JSON.stringify(written), /base64|illustration/)
  assert.equal(await readFile(path, 'utf8'), full)
  assert.equal((await call('read_page')).content[0].text, source)
  assert.equal(
    (await call('read_page', { start: source.indexOf('雪夜'), length: 2 })).content[0].text,
    '雪夜',
  )
  assert.equal((await call('edit_page', { edits: [{ find: '雪夜', replace: '雪村' }] })).isError, false)
  assert.equal((await call('check_page')).isError, false)
  assert.equal(verified, full.replace('雪夜', '雪村'))
  const reused = collectImages(verified)
  assert.deepEqual(
    [...reused],
    [
      ['image-1', box],
      ['image-2', sky],
    ],
  )
  const compact = compactPage(verified, reused)
  assert.equal(compact.match(/\{\{image-1\}\}/g).length, 2)
  assert.deepEqual(materializePage(compact, reused), { html: verified, bytes: Buffer.byteLength(verified) })
  assert.ok(materializePage(compact, collectImages()).error)
})

test('unresolved, misplaced and oversized image references cannot overwrite the previous version', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'forma-worker-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const images = new Map([['image-1', 'data:image/webp;base64,' + 'A'.repeat(100000)]])
  const source = '<img src="{{image-1}}">'
  const save = (html) => callPage(dir, { name: 'write_page', arguments: { html } }, undefined, images)
  const two = source.repeat(2)
  const bytes = materializePage(two, images).bytes
  const exact = two + 'x'.repeat(MAX_HTML - bytes)
  assert.equal((await save(exact)).isError, false)
  const path = join(dir, 'index.html')
  const original = await readFile(path)
  assert.equal(original.length, MAX_HTML)
  for (const invalid of [
    '<img src="{{image-2}}">',
    '<img src="{{image-1}}?size=small">',
    '<img alt="{{image-1}}">',
    '<!--' + source + '-->',
    "<script>let img='" + source + "'</script>",
    '<style>body{background:url({{image-1}})}</style>',
    source + '<img src="{{IMAGE-1}}">',
    source.repeat(3000),
    exact.slice(0, -1) + '雪',
  ]) {
    const response = await save(invalid)
    assert.equal(response.isError, true)
    assert.doesNotMatch(JSON.stringify(response), /base64/)
  }
  assert.deepEqual(await readFile(path), original)
})

test('repeated or oversized embedded images fail before rewriting the last good page', async (t) => {
  const { call, dir } = await fixture(t)
  const img = '<img src="{{WINTER_SKY}}">'
  await call('write_page', { html: img })
  const path = join(dir, 'index.html')
  const original = await readFile(path, 'utf8')
  const remaining = MAX_HTML - Buffer.byteLength(original)
  assert.ok(remaining > 0)
  await call('write_page', { html: img + 'x'.repeat(remaining) })
  assert.equal((await readFile(path)).length, MAX_HTML)
  assert.match(await call('write_page', { html: img + 'x'.repeat(remaining - 1) + '雪' }, true), /16 MiB/)
  assert.match(await call('write_page', { html: img.repeat(8000) }, true), /最多使用一次/)
  assert.match(await call('edit_page', { edits: [{ find: img, replace: img + img }] }, true), /最多使用一次/)
  assert.equal(await readFile(path, 'utf8'), original + 'x'.repeat(remaining))
})

test('stdio MCP rejects unsupported arguments, oversized pages and ambiguous edits without changing the original', async (t) => {
  const { call } = await fixture(t)
  const html = 'item item'
  await call('write_page', { html })
  await call('shell', { command: 'echo' }, true)
  await call('read_brief', { path: '../index.html' }, true)
  await call('read_page', { start: -1 }, true)
  await call('write_page', { html: '汉'.repeat(Math.ceil(MAX_HTML / 3)) }, true)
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
