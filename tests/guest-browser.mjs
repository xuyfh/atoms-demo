// Real browser, same-origin HTTP and application SQL. Only the desktop worker
// and its model output are simulated. No hosted resources or Codex credits.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { once } from 'node:events'
import { access, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { deskApi } from '../server/desk.mjs'
import { deskBrief } from '../src/desk-brief.mjs'
import { fakeD1 } from './hosted-harness.mjs'

const dist = new URL('../dist/', import.meta.url)
await access(new URL('index.html', dist))
const sqlite = new DatabaseSync(':memory:')
for (const name of ['0003_guest_quota', '0004_desk']) {
  const source = await readFile(new URL('../drizzle/' + name + '.sql', import.meta.url), 'utf8')
  for (const sql of source.split('--> statement-breakpoint')) sqlite.prepare(sql.trim()).run()
}
const key = crypto.randomUUID()
const env = { DB: fakeD1(sqlite), FORMA_DESK_SECRET: key }
const errors = []
const received = []
const server = createServer(async (req, res) => {
  try {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks).toString()
    assert.equal(req.headers['x-forma-desk'], undefined)
    assert.equal(req.headers.authorization, undefined)
    assert.equal(req.headers.origin, origin)
    const response = await deskApi(
      new Request(origin + req.url, {
        method: req.method,
        headers: req.headers,
        body,
      }),
      env,
    )
    received.push({ path: req.url, body: JSON.parse(body), status: response.status })
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(await response.text())
  } catch (e) {
    errors.push(e)
    res.writeHead(500).end()
  }
})
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
let origin
async function host(action, body = {}) {
  const time = String(Date.now())
  const json = JSON.stringify(body)
  const signature = createHmac('sha256', key).update([time, action, json].join('\n')).digest('hex')
  const response = await deskApi(
    new Request(origin + '/api/desk/' + action, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', 'x-forma-desk': time + '.' + signature },
      body: json,
    }),
    env,
  )
  const result = await response.json()
  assert.equal(response.status, 200, action + ' ' + (result.error || ''))
  return result
}

async function openBrowser() {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 820 },
    hasTouch: true,
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(10000)
  await context.routeWebSocket('**/*', (socket) => socket.close())
  await context.route('**/*', (route) => {
    const request = route.request()
    const { origin: site, pathname } = new URL(request.url())
    if (site === origin) {
      if (request.method() === 'GET') {
        if (pathname === '/api/config') return route.fulfill({ json: { available: false, desk: true } })
        const file = pathname === '/' ? 'index.html' : pathname.slice(1)
        if (/^(?:index\.html|[\w-]+\.svg|assets\/[\w.-]+\.\w+)$/.test(file))
          return route.fulfill({ path: fileURLToPath(new URL(file, dist)) })
      }
      if (
        request.method() === 'POST' &&
        /^\/api\/desk\/(redeem|status|submit|read|ack|cancel)$/.test(pathname)
      )
        return route.continue()
    }
    errors.push('意外请求 · ' + request.method() + ' ' + site + pathname)
    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', (err) => errors.push(err.message))
  return page
}
const pageSource = (increment) => `<!doctype  html >\r\n<html lang="zh-CN">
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

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = 'http://127.0.0.1:' + server.address().port
  const page = await openBrowser()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const input = page.getByLabel('应用需求')
  const frame = page.frameLocator('.sheet iframe')
  const counter = (n) => frame.locator('output').filter({ hasText: new RegExp('^' + n + '$') })
  const latest = page.locator('.timeline').last()
  const help = page.locator('.guest-help')
  const remote = button('选择模型').filter({ hasText: 'Codex · 远程演示' })
  const waitFor = (name) => page.waitForResponse(origin + '/api/desk/' + name)
  async function generate(prompt, previous, html, remaining) {
    await input.fill(prompt)
    const safe = deskBrief(prompt, !!previous)
    await help.filter({ hasText: safe }).waitFor()
    const [submit] = await Promise.all([waitFor('submit'), button('发送需求').click()])
    assert.equal(submit.status(), 200)
    const { id } = await submit.json()
    assert.deepEqual(submit.request().postDataJSON(), {
      prompt: safe,
      variant: 'A',
      ...(previous ? { previous } : {}),
    })
    const { job } = await host('poll')
    assert.deepEqual(job, { id, prompt: safe, variant: 'A', previous: previous || '' })
    await host('progress', { id, phase: 'writing' })
    await latest.getByText('Codex 正在编写网页').first().waitFor()
    const [ack] = await Promise.all([waitFor('ack'), host('finish', { id, html })])
    assert.equal(ack.status(), 200)
    await latest.locator('.timeline-overview[data-status=done]').waitFor()
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM desk_jobs').get().n, 0)
    await help.filter({ hasText: '剩余 ' + remaining + ' 次' }).waitFor()
  }
  async function chooseVersion(index) {
    await button('版本历史').click()
    const list = page.getByRole('dialog', { name: '版本历史' }).locator('.version')
    assert.equal(await list.count(), 2)
    await list.filter({ hasText: new RegExp('^v' + index) }).click()
  }

  const stranger = await openBrowser()
  await stranger.goto(origin + '/?home')
  await stranger.locator('.guest-help').filter({ hasText: '专属邀请' }).waitFor()
  await stranger.getByLabel('应用需求').fill('做一个计数器')
  await stranger.getByRole('button', { name: '发送需求' }).click()
  await stranger.getByRole('alert').waitFor()
  assert.equal(received.filter((r) => r.path.endsWith('/submit')).length, 0)
  const { token } = await host('invite')
  const link = origin + '/?home#desk=' + token
  await page.goto(link)
  await help.filter({ hasText: '离线' }).waitFor()
  assert.equal(new URL(page.url()).hash, '')
  await stranger.goto(link)
  await stranger.locator('.guest-help').filter({ hasText: '已失效' }).waitFor()
  assert.equal(new URL(stranger.url()).hash, '')
  assert.equal(await stranger.getByRole('button', { name: '选择模型' }).innerText(), '本地引擎')
  assert.equal((await host('poll')).job, null)
  await input.fill('做一个计数器')
  await button('重新连接').click()
  await remote.waitFor()
  assert.equal(await input.inputValue(), '做一个计数器')
  assert.match(await help.innerText(), /主理人的 Mac 与 Codex/)
  assert.match(await help.innerText(), /6 次/)
  assert.equal(await page.locator('input[type=password]').count(), 0)
  await button('双方案').click()
  await help.filter({ hasText: '双方案用 2 次' }).waitFor()
  await button('双方案').click()
  console.log('PASS · 匿名本地体验、一次性邀请、跨浏览器隔离和主机重连')

  const first = pageSource(1),
    second = pageSource(2)
  await generate('做一个计数器，每次加一。只存在浏览器里的用户原文', undefined, first, 5)
  await frame.getByRole('button', { name: '加1' }).click()
  await counter(1).waitFor()
  await generate('把按钮改成加二，保留当前数值', first, second, 4)
  await counter(1).waitFor()
  await frame.getByRole('button', { name: '加2' }).click()
  await counter(3).waitFor()
  await page.reload()
  await remote.waitFor()
  await counter(3).waitFor()
  await chooseVersion(1)
  await counter(1).waitFor()
  await chooseVersion(2)
  await counter(3).waitFor()
  console.log('PASS · 限定参数、真实队列进度、原样网页迭代、确认清理、数据继承和刷新回滚')

  await page.setViewportSize({ width: 390, height: 780 })
  await button('对话').tap()
  await input.fill('功能待定')
  await button('发送需求').tap()
  await page.getByRole('alert').filter({ hasText: '可自动处理的修改' }).waitFor()
  assert.equal(await input.inputValue(), '功能待定')
  assert.equal(received.filter((r) => r.path.endsWith('/submit')).length, 2)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await button('作品').tap()
  await counter(3).waitFor()
  await button('对话').tap()
  await button('切换到本地引擎').tap()
  await button('选择模型').filter({ hasText: '本地引擎' }).waitFor()
  console.log('PASS · 非支持需求不计次、保留原稿和上版作品、触屏切换本地')

  const secondInvite = await host('invite')
  await page.goto(origin + '/?home#desk=' + secondInvite.token)
  await remote.waitFor()
  await input.fill('做一个项目看板')
  await button('双方案').click()
  const [accepted] = await Promise.all([waitFor('submit'), button('发送需求').click()])
  assert.equal(accepted.status(), 200)
  await help.filter({ hasText: '剩余 4 次' }).waitFor()
  assert.deepEqual(
    received
      .filter((r) => r.path.endsWith('/submit'))
      .slice(-2)
      .map((r) => r.body.variant)
      .sort(),
    ['A', 'B'],
  )
  await button('停止生成').click()
  await latest.locator('.timeline-overview[data-status=cancelled]').waitFor()
  await page.waitForLoadState('networkidle')
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM desk_jobs WHERE phase='cancelled'").get().n, 2)
  assert.deepEqual(errors, [])
  console.log('PASS · 双方案独立提交、扣次和停止')
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
  sqlite.close()
}
