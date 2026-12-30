// Private stdio MCP server. The parent supplies one disposable directory.
// No tool accepts a path, executable, command line or network destination.
import { lstatSync } from 'node:fs'
import { basename, isAbsolute } from 'node:path'
import { MAX_HTML } from './html.mjs'
import { tools, result, callPage } from './page-actions.mjs'
import { teamTools, forward } from './team-channel.mjs'

const channel = process.argv[3]
const root = process.argv[2]
if (!root || !isAbsolute(root) || !/^forma-worker-[a-zA-Z0-9]+$/.test(basename(root))) process.exit(1)
const dir = lstatSync(root)
if (
  !dir.isDirectory() ||
  (process.platform !== 'win32' && (dir.uid !== process.getuid() || dir.mode & 0o077))
)
  process.exit(1)
const soloImages = channel ? undefined : new Map()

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
  if (method === 'tools/list') return reply(id, { result: { tools: channel ? teamTools : tools } })
  if (method !== 'tools/call') return reply(id, { error: { code: -32601, message: 'Method not found' } })
  try {
    reply(id, {
      result: channel ? await forward(channel, params) : await callPage(root, params, undefined, soloImages),
    })
  } catch (err) {
    reply(id, { result: result(err.code === 'ENOENT' ? '文件尚未创建。' : '临时文件操作失败。', true) })
  }
}

// One edit may include both the old and new pages, each JSON-escaped.
const packetLimit = 2 * MAX_HTML * 6 + 65536
let pending = ''
for await (const chunk of process.stdin.setEncoding('utf8')) {
  let start = pending.length
  pending += chunk
  let end
  while ((end = pending.indexOf('\n', start)) >= 0) {
    if (end > packetLimit) process.exit(1)
    await handle(pending.slice(0, end))
    pending = pending.slice(end + 1)
    start = 0
  }
  if (pending.length > packetLimit) process.exit(1)
}
