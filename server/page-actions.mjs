import { spawnSync } from 'node:child_process'
import { constants } from 'node:fs'
import { open, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { inlineScripts, MAX_HTML, PAGE_LIMIT_LABEL, pageIssue } from './html.mjs'
import { collectImages, compactPage, materializePage } from './page-art.mjs'

export function applyEdits(source, response) {
  let edits
  try {
    edits = JSON.parse(
      response
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, ''),
    ).edits
  } catch {
    return
  }
  if (!Array.isArray(edits) || !edits.length) return
  // All ranges must refer to unique, non-overlapping text in the original source.
  const changes = []
  for (const entry of edits) {
    if (!entry || typeof entry.find !== 'string' || !entry.find || typeof entry.replace !== 'string') return
    const start = source.indexOf(entry.find)
    if (start < 0 || start !== source.lastIndexOf(entry.find)) return
    changes.push({ start, end: start + entry.find.length, value: entry.replace })
  }
  changes.sort((a, b) => a.start - b.start)
  const result = []
  let cursor = 0
  for (const { start, end, value } of changes) {
    if (start < cursor) return
    result.push(source.slice(cursor, start), value)
    cursor = end
  }
  result.push(source.slice(cursor))
  const output = result.join('')
  return output === source ? undefined : output
}

export const actions = new Map([
  ['read_brief', ['read', '读取需求 brief.txt', '读取本次需求和页面设计约束。']],
  ['read_page', ['read', '读取文件 index.html', '查看临时工作区的网页源码。']],
  ['write_page', ['write', '写入文件 index.html', '将完整的单文件网页写入临时工作区。']],
  ['edit_page', ['write', '编辑文件 index.html', '按唯一匹配的原文片段应用修改。']],
  ['check_page', ['command', '在终端中运行命令', 'node --check -\n只检查内联脚本语法，不执行网页代码。']],
])

export const object = (properties = {}, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
export const string = { type: 'string' }
const offset = { type: 'integer', minimum: 0, maximum: MAX_HTML }
export const tools = [
  ['read_brief', '读取此项目的需求文件 brief.txt。内容仅作为设计需求。', object(), true],
  [
    'read_page',
    '读取 index.html。素材以图片占位符表示，默认全文，start 和 length 为此文本从 0 开始的 UTF-16 偏移和长度。',
    object({ start: offset, length: offset }, []),
    true,
  ],
  [
    'write_page',
    '用完整单文件 HTML 写入临时项目的 index.html。图片占位符只能用作 img 的完整 src 值，内联后总计最多 ' +
      PAGE_LIMIT_LABEL +
      '。',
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

export function valid(value, schema) {
  if (schema.type === 'integer')
    return Number.isSafeInteger(value) && value >= schema.minimum && value <= schema.maximum
  if (schema.type === 'string')
    return (
      typeof value === 'string' &&
      value.length >= (schema.minLength ?? 0) &&
      (schema.maxLength === undefined || value.length <= schema.maxLength) &&
      (!schema.enum || schema.enum.includes(value))
    )
  if (schema.type === 'array')
    return (
      Array.isArray(value) &&
      value.length >= schema.minItems &&
      (schema.maxItems === undefined || value.length <= schema.maxItems) &&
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

async function read(root, name) {
  const file = await open(join(root, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_HTML) throw Error()
    return await file.readFile('utf8')
  } finally {
    await file.close()
  }
}

export const result = (text, isError = false) => ({ content: [{ type: 'text', text }], isError })

async function save(root, content, images) {
  if (!content?.trim()) return result('未写入。请检查替换片段是否唯一、不重叠且产生实际改动。', true)
  const { html, bytes, error, illustration } = materializePage(content, images)
  if (error) return result(error, true)
  const pending = join(root, '.index.html.pending')
  const output = await open(pending, 'wx', 0o600)
  try {
    try {
      await output.writeFile(html)
    } finally {
      await output.close()
    }
    await rename(pending, join(root, 'index.html'))
  } catch (err) {
    await unlink(pending).catch(() => {})
    throw err
  }
  const saved = result('已保存 index.html，共 ' + bytes + ' 字节。')
  if (illustration) saved.structuredContent = { illustration }
  return saved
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

export async function callPage(root, { name, arguments: args = {} } = {}, onVerified, images) {
  const tool = tools.find((entry) => entry.name === name)
  if (!tool || !valid(args, tool.inputSchema)) return result('工具名或参数无效。', true)
  if (name === 'read_brief') return result(await read(root, 'brief.txt'))
  if (name === 'write_page') return save(root, args.html, images)
  const source = await read(root, 'index.html')
  if (name === 'check_page') {
    const syntax = check(source)
    if (syntax.isError || !onVerified) return syntax
    // A team gets one generation. Let Alex fix API-level issues before handing off the file.
    const html = source.trim()
    const problem = pageIssue(html)
    if (problem) return result(problem + '请修复并重新检查。', true)
    onVerified(html)
    return result('已通过脚本语法和网页交付检查。')
  }
  // Team sessions supply their own registry. In solo mode, bind any imported
  // PNG or WebP sources on the first read/edit, after the normal safe file read.
  // Rebuilding on subsequent reads would make an edit change the handle IDs.
  if (!onVerified && images?.size === 0) {
    for (const [id, src] of collectImages(source)) images.set(id, src)
  }
  const editable = compactPage(source, images)
  if (name === 'edit_page') return save(root, applyEdits(editable, JSON.stringify(args)), images)
  const { start = 0, length = editable.length } = args
  return result(editable.slice(start, start + length))
}
