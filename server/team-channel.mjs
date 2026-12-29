import { createServer, createConnection } from 'node:net'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { once } from 'node:events'
import { MAX_HTML } from './html.mjs'
import { tools, object, string } from './page-actions.mjs'

const actor = { ...string, enum: ['emma', 'bob', 'alex'] }
export const teamTools = [
  ...tools,
  {
    name: 'create_plan',
    description:
      '仅限 Mike 读取需求后创建一次任务清单。明确的单页需求直接交给 alex。按需先安排 emma 或 bob，每人一个任务，alex 必须排在最后。标题和具体任务描述会向用户展示。',
    inputSchema: object({
      tasks: {
        type: 'array',
        minItems: 1,
        maxItems: actor.enum.length,
        items: object({
          actor,
          title: { ...string, minLength: 1, maxLength: 80 },
          description: { ...string, minLength: 1, maxLength: 480 },
        }),
      },
    }),
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: 'take_task',
    description: '仅限新启动的 Codex 子代理。亲自认领自己的角色，获得需求和上游交付物。',
    inputSchema: object({ role: actor }),
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: 'write_design',
    description:
      'Alex 在开发前用简短中文撰写设计说明，保存为 DESIGN.md。说明布局、交互、图形和验收要点，内容会展示给用户。',
    inputSchema: object({ description: { ...string, minLength: 1, maxLength: 480 } }),
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: 'submit_work',
    description:
      '提交自己公开可见的交付摘要。只写本角色的成果、具体建议或验收结果，不含路径、隐私、源码、推理过程。',
    inputSchema: object({ summary: { ...string, minLength: 1, maxLength: 320 } }),
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
]

// Each stdio MCP instance can belong to a different Codex thread. Only
// transport metadata identifies the caller. Never take an ID from tool input.
export function forward(path, params) {
  return new Promise((resolve, reject) => {
    const conn = createConnection(path)
    let response = ''
    conn.setEncoding('utf8')
    conn.setTimeout(15000, () => conn.destroy(Error('协作服务超时')))
    conn.on('error', reject)
    conn.on('connect', () =>
      conn.write(
        JSON.stringify({
          thread: params?._meta?.threadId,
          name: params?.name,
          arguments: params?.arguments,
        }) + '\n',
      ),
    )
    conn.on('data', (chunk) => (response += chunk))
    conn.on('end', () => {
      try {
        resolve(JSON.parse(response))
      } catch {
        reject(Error('协作服务已关闭'))
      }
    })
  })
}

// No TCP listener. The worker directory is private and unique for each run.
export async function openChannel(root, handle) {
  const path = process.platform === 'win32' ? '\\\\.\\pipe\\forma-' + randomUUID() : join(root, 't.sock')
  const clients = new Set()
  let queue = Promise.resolve()
  let closing = false
  const server = createServer((conn) => {
    clients.add(conn)
    conn.on('close', () => clients.delete(conn))
    conn.on('error', () => conn.destroy())
    conn.setTimeout(15000, () => conn.destroy())
    conn.setEncoding('utf8')
    let packet = ''
    conn.on('data', function receive(data) {
      packet += data
      if (packet.length > 2 * MAX_HTML * 6 + 65536) return conn.destroy()
      if (!packet.includes('\n')) return
      conn.off('data', receive)
      queue = queue
        .then(async () => {
          if (closing || conn.destroyed) return
          const response = await handle(JSON.parse(packet))
          conn.end(JSON.stringify(response))
        })
        .catch(() => conn.destroy())
    })
  })
  server.listen(path)
  await once(server, 'listening')
  return {
    path,
    async close() {
      closing = true
      const closed = new Promise((resolve) => server.close(resolve))
      for (const socket of clients) socket.destroy()
      await Promise.all([closed, queue])
    },
  }
}
