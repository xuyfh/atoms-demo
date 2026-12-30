// Exercise the production client without touching hosted quotas, external APIs or a local CLI.
// Real loopback HTTP lets us hold a generation open until the first progress event is visible.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { access } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const dist = new URL('../dist/', import.meta.url)
await access(new URL('index.html', dist))
const model = 'GPT-5.3-Codex'
const configuration = {
  available: true,
  publicCodex: true,
  models: [model],
  codex: false,
  team: false,
  guest: { provider: 'OpenRouter', perVisitor: 6, daily: 24, expiresAt: Date.now() + 86_400_000 },
}
const pageSource = (increment) => `<!doctype html><html lang="zh-CN">
<head><title>访客计数器</title></head><body>
<button>加${increment}</button><output></output>
<script>
const count = document.querySelector('output')
count.textContent = localStorage.getItem('counter') || '0'
document.querySelector('button').onclick = () => {
  count.textContent = String(Number(count.textContent) + ${increment})
  localStorage.setItem('counter', count.textContent)
}
</script></body></html>`
const line = (record) => JSON.stringify(record) + '\n'
const server = createServer()
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const context = await browser.newContext({
    viewport: { width: 1360, height: 820 },
    hasTouch: true,
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(10000)
  const errors = []
  let pending = false
  await context.routeWebSocket('**/*', (socket) => socket.close())
  await context.route('**/*', (route) => {
    const request = route.request()
    const { origin: host, pathname } = new URL(request.url())
    if (host === origin) {
      if (request.method() === 'GET') {
        if (pathname === '/api/config') return route.fulfill({ json: configuration })
        const file = pathname === '/' ? 'index.html' : pathname.slice(1)
        if (/^(?:index\.html|[\w-]+\.svg|assets\/[\w.-]+\.\w+)$/.test(file))
          return route.fulfill({ path: fileURLToPath(new URL(file, dist)) })
      }
      if (request.method() === 'POST' && pathname === '/api/generate' && pending) {
        pending = false
        return route.continue()
      }
    }
    errors.push('意外请求 · ' + request.method() + ' ' + host + pathname)
    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', (err) => errors.push(err.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const input = page.getByLabel('应用需求')
  const frame = page.frameLocator('.sheet iframe')
  const counter = (n) => frame.locator('output').filter({ hasText: new RegExp('^' + n + '$') })
  const latest = page.locator('.timeline').last()
  const help = page.locator('.guest-help')
  async function submit(prompt, previous) {
    await input.fill(prompt)
    pending = true
    const [[req, res]] = await Promise.all([
      once(server, 'request', { signal: AbortSignal.timeout(10000) }),
      button('发送需求').click(),
    ])
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    assert.deepEqual(body, { prompt, variant: 'A', ...(previous ? { previous } : {}) })
    assert.equal(req.headers.accept, 'application/x-ndjson')
    assert.equal(req.headers.authorization, undefined)
    if (previous) assert.match(req.headers.cookie || '', /guest=one/)
    return res
  }
  function stream(res, remaining) {
    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': 'guest=one; Path=/; HttpOnly; SameSite=Strict',
      'X-Forma-Remaining': String(remaining),
    })
  }
  async function generate(prompt, previous, html, remaining) {
    const response = await submit(prompt, previous)
    stream(response, remaining)
    const step = {
      at: Date.now(),
      id: 'compose',
      kind: 'generate',
      title: previous ? '修改计数器' : '生成计数器',
    }
    response.write(line({ type: 'step', step: { ...step, status: 'running' } }))
    await latest
      .locator('[data-step-id=compose][data-status=running]')
      .filter({ hasText: step.title })
      .waitFor()
    response.end(
      line({ type: 'step', step: { ...step, status: 'done', ended: Date.now() } }) +
        line({ type: 'result', html, model }),
    )
    await latest.locator('.timeline-overview[data-status=done]').waitFor()
    assert.equal(await latest.locator('[data-step-id=compose]').count(), 1)
    await help.filter({ hasText: '剩余 ' + remaining + ' 次' }).waitFor()
  }
  async function chooseVersion(index) {
    await button('版本历史').click()
    const list = page.getByRole('dialog', { name: '版本历史' }).locator('.version')
    assert.equal(await list.count(), 2)
    await list.filter({ hasText: new RegExp('^v' + index) }).click()
  }
  await page.goto(origin)
  await button('选择模型').filter({ hasText: model }).waitFor()
  await help.filter({ hasText: 'OpenRouter' }).waitFor()
  assert.match(await help.innerText(), /6 次/)
  assert.equal(await page.locator('input[type=password]').count(), 0)
  await button('双方案').click()
  await help.filter({ hasText: '双方案用 2 次' }).waitFor()
  await button('双方案').click()
  const first = pageSource(1),
    second = pageSource(2)
  await generate('做一个计数器，支持点击加一并自动保存', undefined, first, 5)
  await frame.getByRole('button', { name: '加1' }).click()
  await counter(1).waitFor()
  console.log('PASS · 访客默认模型、免登录请求、模拟流式进度与沙箱交互')

  await generate('把按钮改成加二，保留当前数值', first, second, 4)
  await counter(1).waitFor()
  await frame.getByRole('button', { name: '加2' }).click()
  await counter(3).waitFor()
  await page.reload()
  await counter(3).waitFor()
  await chooseVersion(1)
  await counter(1).waitFor()
  await chooseVersion(2)
  await counter(3).waitFor()
  console.log('PASS · 真实传入上版源码、数据继承、历史版本隔离和刷新恢复')

  const prompt = '增加一个清空计数按钮'
  const failed = await submit(prompt, second)
  stream(failed, 3)
  failed.end(line({ type: 'error', error: '模型服务暂时不可用' }))
  await page.getByRole('alert').filter({ hasText: '模型服务暂时不可用' }).waitFor()
  assert.equal(await input.inputValue(), prompt)
  await counter(3).waitFor()
  await page.setViewportSize({ width: 390, height: 780 })
  await button('对话').tap()
  const limited = await submit(prompt, second)
  const message = '今天的公开生成额度已用完，请明天再试。'
  limited.writeHead(429, {
    'Content-Type': 'application/json',
    'Retry-After': '30',
    'X-Forma-Remaining': '0',
  })
  limited.end(JSON.stringify({ error: message }))
  await page.getByRole('alert').filter({ hasText: message }).waitFor()
  await help.filter({ hasText: '剩余 0 次' }).waitFor()
  assert.equal(await input.inputValue(), prompt)
  assert.equal(await page.locator('.artifact').count(), 2)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await button('作品').tap()
  await counter(3).waitFor()
  await button('对话').tap()
  await button('切换到本地引擎').tap()
  await button('选择模型').filter({ hasText: '本地引擎' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS · 中途报错、访客额度耗尽、保留原稿和上版作品、触屏切换本地')
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
