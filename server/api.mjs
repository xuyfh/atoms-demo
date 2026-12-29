import { Script } from 'node:vm'
import { inlineScripts, MAX_HTML } from './html.mjs'
import { buildPrompt } from '../src/buildPrompt.mjs'

const MAX_REQUEST = 640 * 1024
const MAX_RESPONSE = 1024 * 1024
const NDJSON = 'application/x-ndjson'

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function settings() {
  const key = process.env.AI_API_KEY?.trim()
  const primary = process.env.AI_MODEL?.trim()
  const alternate = process.env.AI_MODEL_B?.trim() || primary
  if (!key || !primary) return null
  let url
  try {
    url = new URL(process.env.AI_BASE_URL?.trim() || 'https://api.openai.com/v1')
  } catch {
    return null
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null
  if (url.search || url.hash || url.username || url.password) return null
  url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions'
  return { key, primary, alternate, url }
}

function respond(res, status, data) {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(JSON.stringify(data))
}

// Stream only after request validation. A terminal record replaces the HTTP status once open.
function openStream(res) {
  res.writeHead(200, {
    'Content-Type': NDJSON + '; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    'X-Content-Type-Options': 'nosniff',
  })
  res.flushHeaders()
  return (event) => {
    if (res.destroyed || res.writableEnded) return
    const line = JSON.stringify(event) + '\n'
    if (event.type === 'step') res.write(line)
    else res.end(line)
  }
}

function checkOrigin({ headers }) {
  const { origin, host } = headers
  const site = headers['sec-fetch-site']
  const foreignOrigin = origin && origin !== 'https://' + host && origin !== 'http://' + host
  if (foreignOrigin || (site && !['none', 'same-origin'].includes(site))) {
    throw new RequestError(403, '仅允许本站发起生成请求。')
  }
}

async function readJson(stream, limit, failure) {
  const chunks = []
  let bytes = 0
  for await (const chunk of stream) {
    bytes += chunk.length
    if (bytes > limit) throw failure
    chunks.push(chunk)
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    throw failure
  }
}

async function input(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, '请使用 JSON 提交需求。')
  }
  if (Number(req.headers['content-length']) > MAX_REQUEST) {
    throw new RequestError(413, '请求过大，请精简需求或上一版网页。')
  }
  // Vercel may have parsed this already. Keep the native stream open for a 4xx reply.
  const invalid = new RequestError(400, '请求过大或 JSON 格式有误。')
  let data
  try {
    data = req.body
    if (typeof data === 'string' || Buffer.isBuffer(data)) data = JSON.parse(data.toString())
  } catch {
    throw invalid
  }
  if (data === undefined) {
    data = await readJson(req.iterator({ destroyOnReturn: false }), MAX_REQUEST, invalid)
  }
  const { prompt, previous = '', variant, provider, team = false, recipient } = data ?? {}
  if (provider !== undefined && provider !== 'codex') throw new RequestError(400, '不支持的生成方式。')
  if (typeof team !== 'boolean') throw new RequestError(400, '团队模式开关必须是布尔值。')
  if (team && provider !== 'codex') throw new RequestError(400, '团队模式仅支持本机 Codex CLI。')
  if (recipient !== undefined && (!team || !['mike', 'emma', 'bob', 'alex'].includes(recipient))) {
    throw new RequestError(400, '请先开启团队模式并选择有效成员。')
  }
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000) {
    throw new RequestError(400, '请填写 1 到 4000 个字符的需求。')
  }
  if (variant !== 'A' && variant !== 'B') throw new RequestError(400, '请选择方案 A 或 B。')
  if (typeof previous !== 'string' || Buffer.byteLength(previous) > MAX_HTML) {
    throw new RequestError(400, '上一版 HTML 格式有误或超过了 256 KiB。')
  }
  return { prompt: prompt.trim(), previous, variant, provider, team, recipient }
}

// A quality check for repair feedback. Only the preview sandbox isolates generated code.
function issue(html) {
  if (!/^<!doctype\s+html\s*>\s*<html\b/i.test(html) || !/<\/html>$/i.test(html) || !/<body\b/i.test(html)) {
    return '文件结构不完整。请检查开头的 <!doctype html>、紧随的 <html>、明确的 <body> 以及结尾的 </html>。'
  }
  const resources =
    /<(?:script|link|img|source|iframe|video|audio)\b[^<>]*?\s(?:src|href)\s*=\s*["']?([^\s"'>]+)/gi
  for (const [, src] of html.matchAll(resources)) {
    if (!/^(?:data:|#)/i.test(src)) return '发现外部资源，请改用内联样式、脚本和 SVG。'
  }
  if (/@import\s+(?:url\(|["'])|url\(\s*["']?(?:https?:)?\/\//i.test(html)) {
    return '请移除外部 CSS 引用和远程资源。'
  }
  let hasStorage = false
  for (const js of inlineScripts(html)) {
    try {
      new Script(js)
    } catch {
      return '内联脚本有语法错误，请检查引号、括号和变量声明。'
    }
    if (js.includes('localStorage')) hasStorage = true
  }
  if (!hasStorage) return '需要用内联 JavaScript 实现真实交互，并使用 localStorage 保存和加载数据。'
}

async function complete(config, model, messages, signal) {
  const response = await fetch(config.url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, stream: false }),
    redirect: 'error',
    signal,
  })
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status === 429) throw new RequestError(429, '模型额度不足或请求过于频繁，请稍后重试。')
    if ([401, 403].includes(response.status)) throw new RequestError(502, '模型鉴权失败，请检查服务端配置。')
    throw new RequestError(502, '模型未能完成请求，请检查模型配置或精简需求后重试。')
  }
  const badResponse = new RequestError(502, '模型返回格式异常，请重试。')
  if (!response.body) throw badResponse
  const data = await readJson(response.body, MAX_RESPONSE, badResponse)
  const text = data?.choices?.[0]?.message?.content
  if (typeof text !== 'string') throw badResponse
  return text
}

function unwrap(text) {
  return text
    .trim()
    .replace(/^```(?:html)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
}

async function generate(config, { prompt, previous, variant, team, recipient }, signal, emit) {
  const model = variant === 'B' ? config.alternate : config.primary
  const messages = [{ role: 'system', content: buildPrompt(variant) }]
  if (previous) messages.push({ role: 'user', content: '待编辑旧版网页：\n' + previous })
  messages.push({ role: 'user', content: prompt })

  async function attempt(number) {
    signal.throwIfAborted()
    const html = unwrap(
      config.cli
        ? await config.cli(messages, signal, previous, emit, { team, recipient })
        : await complete(config, model, messages, signal),
    )
    signal.throwIfAborted()
    const check = {
      id: 'api-check-' + number,
      kind: 'check',
      title: number === 1 ? '检查 index.html' : '复查 index.html',
      at: Date.now(),
    }
    emit({ ...check, status: 'running' })
    const oversized = Buffer.byteLength(html) > MAX_HTML
    const problem = oversized ? '请精简代码，完整文件不能超过 256 KiB。' : issue(html)
    emit({
      ...check,
      status: problem ? 'failed' : 'done',
      detail: problem || '已检查文件结构、外部资源引用、脚本语法和本地存储调用。',
      ended: Date.now(),
    })
    return { html, problem, oversized }
  }

  const first = await attempt(1)
  if (!first.problem) return { html: first.html, model }
  // A second team run would incur another round of multi-agent usage.
  if (team) throw new RequestError(502, '团队交付的网页未通过检查。' + first.problem + '可切回单人模式重试。')
  if (first.html && !first.oversized) messages.push({ role: 'assistant', content: first.html })
  messages.push({ role: 'user', content: first.problem + '请修复并重新输出完整的单个 HTML 文件。' })
  const repair = { id: 'api-repair', kind: 'repair', title: '自动修复网页', at: Date.now() }
  emit({ ...repair, status: 'running', detail: first.problem })
  try {
    const fixed = await attempt(2)
    if (fixed.problem) throw new RequestError(502, '自动修复后网页仍不合格。' + fixed.problem)
    emit({ ...repair, status: 'done', detail: '修复后的文件已通过复查。', ended: Date.now() })
    return { html: fixed.html, model }
  } catch (error) {
    emit({ ...repair, status: 'failed', detail: '修复未完成。', ended: Date.now() })
    throw error
  }
}

// Shared process budget for an anonymous demo. Configure spend limits at the provider too.
const starts = []
let active = 0

function localRequest(req) {
  const { socket, headers } = req
  return (
    socket.localAddress === '127.0.0.1' &&
    socket.remoteAddress === '127.0.0.1' &&
    headers.host === '127.0.0.1:' + socket.localPort &&
    !Object.keys(headers).some((name) => name === 'forwarded' || name.startsWith('x-forwarded-'))
  )
}

async function run(req, res, config, cli, teamAvailable) {
  const request = await input(req)
  if (request.provider === 'codex') {
    if (
      !cli ||
      req.headers.origin !== 'http://' + req.headers.host ||
      req.headers['sec-fetch-site'] !== 'same-origin'
    ) {
      throw new RequestError(403, '请从本机 Codex 工作台发起请求。')
    }
    if (request.team && !teamAvailable) {
      throw new RequestError(503, '当前 Codex CLI 不支持团队模式，请切回单人模式。')
    }
    const model = request.team ? 'Codex CLI · 团队' : 'Codex CLI'
    config = { primary: model, alternate: model, cli }
  }
  if (!config) throw new RequestError(503, '尚未配置在线模型，请使用本地模式。')
  if (res.destroyed) return
  const now = Date.now()
  while (starts.length && now - starts[0] >= 60_000) starts.shift()
  if (active >= 4 || starts.length >= 12) throw new RequestError(429, '生成请求较多，请稍后再试。')

  const client = new AbortController()
  const timeout = AbortSignal.timeout(request.team ? 900_000 : config.cli ? 600_000 : 90_000)
  const signal = AbortSignal.any([client.signal, timeout])
  const cancel = () => client.abort()
  res.once('close', cancel)
  starts.push(now)
  active++
  let stream
  try {
    if (config.cli && req.headers.accept?.toLowerCase() === NDJSON) stream = openStream(res)
    const result = await generate(config, request, signal, (step) => stream?.({ type: 'step', step }))
    if (stream) stream({ type: 'result', ...result })
    else respond(res, 200, result)
  } catch (error) {
    if (timeout.aborted)
      error = new RequestError(
        504,
        request.team ? '团队协作超时，请精简需求或切回单人模式重试。' : '生成超时，请精简需求后重试。',
      )
    else if (config.cli && !(error instanceof RequestError))
      error = new RequestError(
        502,
        request.team
          ? '团队协作未完成，请检查本机 Codex 登录、网络和额度，或切回单人模式。'
          : 'Codex 生成失败，请检查 CLI 登录、网络和额度。',
      )
    if (!stream) throw error
    stream({ type: 'error', error: error.message })
  } finally {
    active--
    res.off('close', cancel)
  }
}

export async function handleApi(req, res, cli, teamAvailable = false) {
  const path = req.url.split('?')[0]
  if (path !== '/api/config' && path !== '/api/generate') return false
  try {
    const expected = path === '/api/config' ? 'GET' : 'POST'
    if (req.method !== expected) {
      res.setHeader('Allow', expected)
      throw new RequestError(405, '请求方式不支持。')
    }
    const config = settings()
    const localCli = typeof cli === 'function' && localRequest(req) ? cli : undefined
    const canTeam = !!localCli && teamAvailable === true
    if (expected === 'GET') {
      const models = config ? [...new Set([config.primary, config.alternate])] : []
      respond(res, 200, {
        available: !!config,
        models,
        ...(localCli ? { codex: true } : {}),
        ...(canTeam ? { team: true } : {}),
      })
    } else {
      checkOrigin(req)
      await run(req, res, config, localCli, canTeam)
    }
  } catch (error) {
    if (!req.complete) req.resume()
    if (error instanceof RequestError) respond(res, error.status, { error: error.message })
    else respond(res, 502, { error: '暂时无法连接模型服务，请稍后重试。' })
  }
  return true
}
