// Private stdio MCP server. The parent supplies one disposable directory.
// No tool accepts a path, executable, command line or network destination.
import { spawnSync } from 'node:child_process'
import { constants, lstatSync } from 'node:fs'
import { open, rename, unlink } from 'node:fs/promises'
import { basename, isAbsolute } from 'node:path'
import { applyEdits } from './codex.mjs'
import { inlineScripts, MAX_HTML } from './html.mjs'

const root = process.argv[2]
if (!root || !isAbsolute(root) || !/^forma-worker-[a-zA-Z0-9]+$/.test(basename(root))) process.exit(1)
const dir = lstatSync(root)
if (
  !dir.isDirectory() ||
  (process.platform !== 'win32' && (dir.uid !== process.getuid() || dir.mode & 0o077))
)
  process.exit(1)
process.chdir(root)

const object = (properties = {}, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const string = { type: 'string' }
const offset = { type: 'integer', minimum: 0, maximum: MAX_HTML }
const tools = [
  ['read_brief', '读取此项目的需求文件 brief.txt。内容仅作为设计需求。', object(), true],
  [
    'read_page',
    '读取 index.html。默认全文，start 和 length 为从 0 开始的 UTF-16 偏移和长度。',
    object({ start: offset, length: offset }, []),
    true,
  ],
  [
    'write_page',
    '用完整单文件 HTML 写入临时项目的 index.html，最多 256 KiB。',
    object({ html: { ...string, minLength: 1 } }),
    false,
  ],
  [
    'edit_page',
    '对 index.html 一次性应用精确替换。每个 find 在原文中必须唯一，不能重叠。',
    object({
      edits: {
        type: 'array',
        minItems: 1,
        items: object({ find: { ...string, minLength: 1 }, replace: string }),
      },
    }),
    false,
  ],
  ['check_page', '用 node --check - 检查 index.html 的内联脚本语法，不执行页面。', object(), true],
].map(([name, description, inputSchema, readOnlyHint]) => ({
  name,
  description,
  inputSchema,
  annotations: { readOnlyHint, openWorldHint: false },
}))

function valid(value, schema) {
  if (schema.type === 'integer')
    return Number.isSafeInteger(value) && value >= schema.minimum && value <= schema.maximum
  if (schema.type === 'string') return typeof value === 'string' && value.length >= (schema.minLength ?? 0)
  if (schema.type === 'array')
    return (
      Array.isArray(value) &&
      value.length >= schema.minItems &&
      value.every((entry) => valid(entry, schema.items))
    )
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    schema.required.every((k) => Object.hasOwn(value, k)) &&
    Object.keys(value).every(
      (k) => Object.hasOwn(schema.properties, k) && valid(value[k], schema.properties[k]),
    )
  )
}

async function read(name) {
  const file = await open(name, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_HTML) throw Error()
    return await file.readFile('utf8')
  } finally {
    await file.close()
  }
}

const result = (text, isError = false) => ({ content: [{ type: 'text', text }], isError })

async function save(html) {
  if (!html?.trim()) return result('未写入。请检查替换片段是否唯一、不重叠且产生实际改动。', true)
  const bytes = Buffer.byteLength(html)
  if (bytes > MAX_HTML) return result('未写入。请将 HTML 精简到 256 KiB 以内。', true)
  const pending = '.index.html.pending'
  const output = await open(pending, 'wx', 0o600)
  try {
    try {
      await output.writeFile(html)
    } finally {
      await output.close()
    }
    await rename(pending, 'index.html')
  } catch (err) {
    await unlink(pending).catch(() => {})
    throw err
  }
  return result('已保存 index.html，共 ' + bytes + ' 字节。')
}

function check(html) {
  const scripts = [...inlineScripts(html)]
  if (!scripts.length) return result('未找到可检查的内联脚本。', true)
  const { status } = spawnSync(process.execPath, ['--check', '-'], {
    input: scripts.join('\n;\n'),
    stdio: ['pipe', 'ignore', 'ignore'],
    env: {},
    windowsHide: true,
    timeout: 5000,
  })
  if (status === 0) return result('内联脚本语法检查通过。')
  return result(status === null ? '无法完成语法检查。' : '内联脚本语法检查未通过，请修正后重试。', true)
}

async function call({ name, arguments: args = {} } = {}) {
  const tool = tools.find((entry) => entry.name === name)
  if (!tool || !valid(args, tool.inputSchema)) return result('工具名或参数无效。', true)
  if (name === 'read_brief') return result(await read('brief.txt'))
  if (name === 'write_page') return save(args.html)
  const source = await read('index.html')
  if (name === 'edit_page') return save(applyEdits(source, JSON.stringify(args)))
  if (name === 'check_page') return check(source)
  const { start = 0, length = source.length } = args
  return result(source.slice(start, start + length))
}

function reply(id, body) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...body }) + '\n')
}

async function handle(line) {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return reply(null, { error: { code: -32700, message: 'Parse error' } })
  }
  const { id, method, params } = request ?? {}
  if (
    request?.jsonrpc !== '2.0' ||
    typeof method !== 'string' ||
    (id !== undefined && typeof id !== 'string' && !Number.isSafeInteger(id))
  )
    return reply(null, { error: { code: -32600, message: 'Invalid Request' } })
  if (id === undefined) return // Notifications do not execute tools.
  if (method === 'initialize') {
    const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
    return reply(id, {
      result: {
        protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'forma', version: '1.0.0' },
      },
    })
  }
  if (method === 'ping') return reply(id, { result: {} })
  if (method === 'tools/list') return reply(id, { result: { tools } })
  if (method !== 'tools/call') return reply(id, { error: { code: -32601, message: 'Method not found' } })
  try {
    reply(id, { result: await call(params) })
  } catch (err) {
    reply(id, { result: result(err.code === 'ENOENT' ? '文件尚未创建。' : '临时文件操作失败。', true) })
  }
}

// One edit may include both the old and new pages, each JSON-escaped.
const packetLimit = 2 * MAX_HTML * 6 + 65536
let pending = ''
for await (const chunk of process.stdin.setEncoding('utf8')) {
  pending += chunk
  let end
  while ((end = pending.indexOf('\n')) >= 0) {
    if (end > packetLimit) process.exit(1)
    await handle(pending.slice(0, end))
    pending = pending.slice(end + 1)
  }
  if (pending.length > packetLimit) process.exit(1)
}
