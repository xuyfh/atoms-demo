import { ChangeSet, Text } from '@codemirror/state'
import { rebaseUpdates } from '@codemirror/collab'
import { MAX_HTML, PAGE_LIMIT_LABEL } from '../src/limits.mjs'

const encoder = new TextEncoder()
export const bytesOf = (text) => encoder.encode(text).byteLength
// A pull is atomic: never truncate the changes CodeMirror must acknowledge.
// Bound both the wire representation and the work to map many tiny operations.
export const responseBudget = 2 * MAX_HTML + 1024 * 1024
export const maxUpdates = 4096
const maxSections = 65536
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export function fail(status, message) {
  throw Object.assign(Error(message), { status })
}
function invalid() {
  fail(400, '协作变更格式有误，请重新检查编辑内容。')
}
function tooLarge() {
  fail(413, '协作文稿不能超过 ' + PAGE_LIMIT_LABEL + '。')
}
export function expired() {
  fail(409, '需要同步的变更过多，请先保留本地修改并重新打开项目。')
}

// ChangeSet.fromJSON handles the CodeMirror format but accepts negative,
// fractional and unbounded section lengths. Validate before any mapping.
function incoming(updates, userId, length) {
  let sections = 0
  const prefix = userId + ':'
  return updates.map((update) => {
    const { clientID, changes } = update ?? {}
    if (
      typeof clientID !== 'string' ||
      !clientID.startsWith(prefix) ||
      !uuid.test(clientID.slice(prefix.length))
    )
      fail(403, '编辑会话与当前账号不匹配。')
    if (clientID !== updates[0].clientID || !Array.isArray(changes)) invalid()
    sections += changes.length
    if (sections > maxSections) fail(413, '单次修改的片段过多，请分批提交。')
    let source = 0
    for (const part of changes) {
      const n = Array.isArray(part) ? part[0] : part
      if (!Number.isSafeInteger(n) || n < 0 || n > length - source) invalid()
      source += n
      if (typeof part === 'number') {
        if (!n) invalid()
      } else {
        if (part.length === 1 && !n) invalid()
        for (let i = 1; i < part.length; i++) {
          const text = part[i]
          if (typeof text !== 'string' || !text.isWellFormed() || /[\n\0]/.test(text)) invalid()
        }
        if (part.length === 2 && !part[1]) invalid()
      }
    }
    if (source !== length) invalid()
    const parsed = ChangeSet.fromJSON(changes)
    length = parsed.newLength
    if (length > MAX_HTML) tooLarge()
    return { clientID, changes: parsed }
  })
}

// Positions are UTF-16 offsets, but the application limit counts UTF-8 bytes.
// Only re-measure the ranges touched by each operation, not the entire document.
function apply(doc, changes, bytes) {
  if (changes.length !== doc.length) invalid()
  if (changes.newLength > MAX_HTML) tooLarge()
  changes.iterChanges((from, to, _fromB, _toB, insert) => {
    const removed = doc.sliceString(from, to)
    if (!removed.isWellFormed()) invalid()
    bytes += bytesOf(insert.toString()) - bytesOf(removed)
  })
  if (bytes > MAX_HTML) tooLarge()
  return { doc: changes.apply(doc), bytes }
}

export function snapshot(body) {
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (
    !name ||
    name.length > 240 ||
    [...name].length > 120 ||
    !name.isWellFormed() ||
    /[\u0000-\u001f]/.test(name)
  )
    fail(400, '请输入 1–120 个字符的项目名称。')
  const html = body?.html
  if (typeof html !== 'string' || !html.trim() || !html.isWellFormed() || html.includes('\0'))
    fail(400, '请提供有效的 HTML 文本。')
  if (bytesOf(html) > MAX_HTML) fail(413, '网页不能超过 ' + PAGE_LIMIT_LABEL + '。')
  return { name, html }
}

export function liveAction({ parts, method, user, role, body }) {
  const [category, , section, action] = parts
  if (category !== 'projects' || section !== 'live') return
  if (!user || !['owner', 'editor', 'viewer'].includes(role)) fail(403, '你没有该项目的访问权限。')
  const load = parts.length === 3 && method === 'GET'
  const post = parts.length === 4 && method === 'POST'
  const save = post && action === 'save'
  const changes = post && action === 'changes'
  if (!load && !save && !changes) return
  if (changes && !Array.isArray(body?.updates)) invalid()
  if (changes && body.updates.length > maxUpdates) fail(413, '单次变更过多，请分批提交。')
  if (role === 'viewer' && (save || (changes && body.updates.length))) fail(403, '查看者不能编辑或保存项目。')
  if (!load && (!Number.isSafeInteger(body?.clock) || body.clock < 0)) invalid()

  return load ? 'load' : save ? 'save' : 'changes'
}

export function checkProgress(state, body, save) {
  if (body.clock > state.clock) fail(409, '协作文稿的进度不匹配，请重新打开项目。')
  if (save && (body.clock !== state.clock || body.version !== state.version))
    fail(409, '其他成员刚刚更新了项目，请同步后再保存。')
}

export function merge(html, updates, size, submitted, userId) {
  let budget = responseBudget - size
  const prior = updates.map(({ clientID, changes }) => ({ clientID, changes: ChangeSet.fromJSON(changes) }))
  const pending = incoming(submitted, userId, prior[0]?.changes.length ?? html.length)
  // This also filters the prefix already committed if a response was lost.
  const rebased = rebaseUpdates(pending, prior)
  if (!rebased.length) return { nextHtml: html, accepted: [] }
  if (rebased.length + updates.length > maxUpdates) expired()
  let doc = Text.of(html.split('\n'))
  let bytes = bytesOf(html)
  const accepted = []
  for (const { changes, clientID } of rebased) {
    ;({ doc, bytes } = apply(doc, changes, bytes))
    const change = { clientID, changes: changes.toJSON() }
    const payload = JSON.stringify(change)
    budget -= bytesOf(payload) + 1
    if (budget < 0) expired()
    accepted.push(change)
  }
  const result = doc.toString()
  if (!result.isWellFormed()) invalid()

  return { nextHtml: result, accepted }
}
