import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { chromium } from 'playwright'

const app = new URL(process.env.APP_URL || 'http://127.0.0.1:4173/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(app.hostname), '团队测试仅访问本机')
assert.ok(['http:', 'https:'].includes(app.protocol))
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
// Always POST to an isolated test server, even when APP_URL points at a real Codex instance.
// Unlike route.fulfill(), an open HTTP response lets us observe concurrent work and cancellation.
const mock = createServer()
try {
  mock.listen(0, '127.0.0.1')
  await once(mock, 'listening')
  const url = new URL(app.pathname, 'http://127.0.0.1:' + mock.address().port)
  const api = new URL('./api/generate', url).pathname
  const context = await browser.newContext({
    viewport: { width: 1360, height: 820 },
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(8500)
  const errors = []
  let config = { models: [], codex: true, team: true }
  let expecting = false
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
  await context.routeWebSocket('**/*', (socket) => socket.close())
  await context.route('**/*', async (route) => {
    const req = route.request()
    const target = new URL(req.url())
    if (target.origin === url.origin) {
      if (req.method() === 'POST' && target.pathname === api && expecting) {
        expecting = false
        return route.continue()
      }
      if (req.method() === 'GET') {
        if (target.pathname === new URL('./api/config', url).pathname) return route.fulfill({ json: config })
        if (!target.pathname.includes('/api/')) {
          // Copy only the path, never accept a different origin or follow a redirect.
          const asset = new URL(app)
          asset.pathname = target.pathname
          asset.search = target.search
          const response = await context.request.get(asset.href, { maxRedirects: 0 })
          if (response.status() >= 300 && response.status() < 400) {
            errors.push('静态资源发生重定向 · ' + target.pathname)
            return route.abort()
          }
          return route.fulfill({ response })
        }
      }
    }
    errors.push('意外请求 · ' + req.method() + ' ' + target.origin + target.pathname)
    return route.abort()
  })

  const page = await context.newPage()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const input = page.getByLabel('应用需求')
  const toggle = page.getByRole('switch', { name: '团队模式' })
  const team = page.locator('.timeline[data-team=true]').last()
  const status = (state) => team.locator('.team-status[data-status=' + state + ']')
  const actor = (id) => team.locator('.team-turn[data-actor=' + id + ']').first()
  const frame = page.frameLocator('.sheet iframe')
  const counter = frame.locator('#counter')
  async function enableTeam() {
    await button('更多输入选项').click()
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    const hint = await toggle.evaluate(
      (el) => document.getElementById(el.getAttribute('aria-describedby')).textContent,
    )
    assert.match(hint, /每个方案最多发起 6 次生图请求，含左右扩图/)
    await toggle.click()
    await page.locator('.team-strip').waitFor()
  }
  async function submit(prompt, { recipient, single = false } = {}) {
    await input.fill(prompt)
    expecting = true
    const [[req, res]] = await Promise.all([
      once(mock, 'request', { signal: AbortSignal.timeout(8500) }),
      button('发送需求').click(),
    ])
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    assert.equal(req.headers.accept, 'application/x-ndjson')
    assert.equal(body.provider, 'codex')
    assert.equal(body.prompt, prompt)
    assert.equal(body.team, single ? undefined : true)
    assert.equal(body.recipient, recipient)
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' })
    return res
  }
  const record = (step) => JSON.stringify({ type: 'step', step }) + '\n'
  const running = (id, actor, kind, title) => ({ id, actor, kind, title, at: Date.now(), status: 'running' })
  const done = (step, detail) => record({ ...step, detail, status: 'done', ended: Date.now() })
  const result =
    JSON.stringify({
      type: 'result',
      model: 'Codex CLI',
      html: '<!doctype html><html><head><title>团队计数器</title></head><body><button id="counter">0</button><script>const btn=document.querySelector("button");btn.onclick=()=>btn.textContent=String(+btn.textContent+1)</script></body></html>',
    }) + '\n'
  const delegate = () =>
    done(running('assign', 'mike', 'delegate', '分配计数器任务'), 'Emma 和 Bob 并行准备。')
  async function expand() {
    const control = team.locator('.timeline-toggle')
    if ((await control.getAttribute('aria-expanded')) !== 'true') await control.click()
    return control
  }
  async function verifySaved() {
    await counter.waitFor()
    await status('done').waitFor()
    const control = await expand()
    for (const id of ['mike', 'emma', 'bob', 'alex', 'system']) await actor(id).waitFor()
    await actor('alex').locator('[data-step-id=page]').waitFor()
    await actor('system').locator('[data-step-id=validate]').waitFor()
    await actor('mike').locator('[data-kind=delegate] summary').click()
    await actor('mike').getByText('Emma 和 Bob 并行准备。').waitFor()
    const brief = team.locator('[data-step-id=brief]')
    assert.equal(await brief.count(), 1)
    assert.equal(await brief.getAttribute('data-status'), 'done')
    await brief.locator('summary').click()
    await brief.getByText('确认了按钮行为。').waitFor()
    await actor('emma').locator('.team-turn-toggle').click()
    await brief.waitFor({ state: 'hidden' })
    await actor('emma').locator('.team-turn-toggle').click()
    await brief.waitFor()
    await control.click()
    await actor('mike').waitFor({ state: 'hidden' })
    await control.click()
    await actor('alex').waitFor()
    await page.locator('.bubble .prompt-recipient').filter({ hasText: '@Emma' }).waitFor()
  }

  await page.goto(url.href)
  await button('选择模型').filter({ hasText: 'Codex CLI' }).waitFor()
  await button('选择模型').click()
  const settings = page.getByRole('dialog', { name: '模型设置' })
  await settings.getByText(/6 次生图请求.*普通分层场景需要 3 次生图.*左右各扩图一次/).waitFor()
  await settings.getByRole('button', { name: '关闭' }).click()
  await button('新建项目').click()
  await enableTeam()
  await input.fill('@')
  await page.getByRole('option', { name: /Emma/ }).click()
  await page.locator('.team-recipient').filter({ hasText: '@Emma' }).waitFor()
  assert.equal(await input.inputValue(), '')
  const reply = await submit('做一个点击后加一的计数器', { recipient: 'emma' })
  const emma = running('brief', 'emma', 'read', '确认计数器交互')
  const bob = running('layout', 'bob', 'tool', '设计按钮布局')
  reply.write(delegate() + record(emma) + record(bob))
  await status('running').getByText('并行工作中').waitFor()
  assert.match(await status('running').innerText(), /Emma、Bob/)
  await actor('emma').locator('[data-status=running]').first().waitFor()
  reply.end(
    done(bob) +
      done(emma, '确认了按钮行为。') +
      done(running('page', 'alex', 'write', '编写计数器')) +
      done(running('validate', undefined, 'check', '核对页面结构')) +
      result,
  )
  await verifySaved()
  await counter.click()
  assert.equal(await counter.innerText(), '1')
  await page.reload()
  await verifySaved()
  console.log('PASS · 默认单人、@Emma、并行进度、任务去重、详情折叠、可用预览和刷新恢复')

  await button('选择模型').filter({ hasText: 'Codex CLI' }).waitFor()
  await button('新建项目').click()
  if (!(await page.locator('.team-strip').isVisible())) await enableTeam()
  const failed = await submit('确认计数按钮的布局')
  failed.end(delegate() + record(emma) + JSON.stringify({ type: 'error', error: '测试分工中断' }) + '\n')
  await page.getByRole('alert').filter({ hasText: '测试分工中断' }).waitFor()
  await status('failed').waitFor()
  assert.equal(await actor('emma').getAttribute('data-status'), 'failed')
  assert.equal(await page.locator('.artifact').count(), 0)

  const retry = '重新准备计数按钮'
  const stopped = await submit(retry)
  stopped.write(delegate() + record(bob))
  await status('running').filter({ hasText: 'Bob' }).waitFor()
  await Promise.all([
    once(stopped, 'close', { signal: AbortSignal.timeout(8500) }),
    button('停止生成').click(),
  ])
  await status('cancelled').waitFor()
  assert.equal(await actor('bob').getAttribute('data-status'), 'cancelled')
  assert.equal(await input.inputValue(), retry)
  assert.equal(await page.locator('.artifact').count(), 0)
  await button('切回单人模式').click()
  await page.locator('.team-strip').waitFor({ state: 'hidden' })
  const single = await submit('创建单人计数器', { single: true })
  single.end(done(running('single', undefined, 'write', '完成计数按钮')) + result)
  await counter.waitFor()
  await page.locator('.timeline[data-team=false] .timeline-overview[data-status=done]').waitFor()
  assert.equal(await team.count(), 0)
  console.log('PASS · 团队失败、停止时中断响应、恢复输入和切回单人模式')

  config = { models: [] }
  await page.goto(new URL('?home', url).href)
  await button('更多输入选项').click()
  await toggle.waitFor()
  assert.ok(await toggle.isDisabled())
  await page.keyboard.press('Escape')
  await toggle.waitFor({ state: 'hidden' })
  await input.fill('@Emma')
  await page.locator('.member-hint').waitFor()
  assert.equal(await page.getByRole('option', { name: /Emma/ }).count(), 0)
  await input.press('Escape')
  await input.fill('创建一个专注 25 分钟的番茄钟')
  await button('发送需求').click()
  await frame.locator('#time').waitFor()
  assert.equal(await team.count(), 0)
  await page.goto(new URL('?example=team', url).href)
  const sample = page.locator('.timeline[data-recorded=true][data-team=true]').last()
  await sample.waitFor()
  await expand()
  for (const id of ['mike', 'emma', 'bob', 'alex']) await actor(id).waitFor()
  await sample.locator('.timeline-replay').click()
  await button('结束回放').click()
  await sample.locator('.team-status[data-status=done]').waitFor()
  const add = frame.locator('#add')
  const undo = frame.locator('#undo')
  const count = frame.locator('#count')
  await add.waitFor()
  assert.ok(await undo.isDisabled())
  await add.click()
  await add.click()
  await undo.click()
  assert.equal(await count.innerText(), '1')
  await page.setViewportSize({ width: 375, height: 812 })
  await button('作品').click()
  await page.reload()
  await add.waitFor()
  assert.equal(await count.innerText(), '1')
  const controls = await page.locator('.design-bar').boundingBox()
  const action = await add.boundingBox()
  assert.ok(action.y + action.height <= controls.y)
  for (let i = 0; i < 8; i++) await add.click()
  assert.equal(await count.innerText(), '9')
  assert.equal(await frame.locator('#cups .full').count(), 8)
  assert.deepEqual(errors, [])
  console.log('PASS · 静态配置禁用团队请求，协作回放、饮水记录恢复与窄屏操作，全程仅访问本机')
} finally {
  mock.closeAllConnections()
  mock.close()
  await browser.close()
}
