// Real browser, same-origin HTTP and application SQL. Only the desktop worker
// and its model output are simulated. No hosted resources or Codex credits.
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { once } from 'node:events'
import { access, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { deskApi } from '../server/desk.mjs'
import { createDeskEvents } from '../server/desk-events.mjs'
import { PART_BYTES } from '../src/desk-protocol.mjs'
import { deskBrief } from '../src/desk-brief.mjs'
import { fakeD1, fakeR2 } from './hosted-harness.mjs'

const dist = new URL('../dist/', import.meta.url)
await access(new URL('index.html', dist))
const sqlite = new DatabaseSync(':memory:')
for (const name of [
  '0003_guest_quota',
  '0004_desk',
  '0005_desk_team',
  '0006_desk_trial_retry',
  '0007_app_services',
]) {
  const source = await readFile(new URL('../drizzle/' + name + '.sql', import.meta.url), 'utf8')
  for (const sql of source.split('--> statement-breakpoint')) sqlite.prepare(sql.trim()).run()
}
const key = crypto.randomUUID()
const env = { DB: fakeD1(sqlite), BUCKET: fakeR2(), FORMA_DESK_SECRET: key }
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
        if (
          /^(?:index\.html|view\.html|[\w-]+\.svg|publish\/(?:video|web|game|slides)\.svg|assets\/[\w.-]+\.\w+)$/.test(
            file,
          )
        )
          return route.fulfill({ path: fileURLToPath(new URL(file, dist)) })
      }
      if (
        request.method() === 'POST' &&
        /^\/api\/(?:desk\/(?:redeem|status|submit|read|part|ack|cancel)|apps\/[a-f0-9-]{36})$/.test(pathname)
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
const pageSource = (
  increment,
  { title = '访客计数器', label = '加' + increment, key = 'counter' } = {},
) => `<!doctype  html >\r\n<html lang="zh-CN">
<head><title>${title}</title></head><body>
<button>${label}</button><output></output>
<script>
const count = document.querySelector('output')
count.textContent = localStorage.getItem('${key}') || '0'
document.querySelector('button').onclick = () => {
  count.textContent = String(Number(count.textContent) + ${increment})
  localStorage.setItem('${key}', count.textContent)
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
  const remoteTeam = button('选择模型').filter({ hasText: 'Codex · 远程团队' })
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
  await stranger.locator('.guest-help').filter({ hasText: '公开演示已暂停' }).waitFor()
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
  await remoteTeam.waitFor()
  assert.equal(await input.inputValue(), '做一个计数器')
  assert.match(await help.innerText(), /主理人的 Mac 与 Codex/)
  assert.match(await help.innerText(), /6 次/)
  assert.equal(await page.locator('input[type=password]').count(), 0)
  assert.equal(await button('双方案').isDisabled(), true)
  await button('切回单人模式').click()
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
  await remoteTeam.waitFor()
  await button('切回单人模式').click()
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

  await page.setViewportSize({ width: 1360, height: 820 })
  assert.equal((await host('poll')).job, null)
  const trial = await host('invite', { trial: true })
  await page.goto(origin + '/?home&acceptance=1#desk=' + trial.token)
  await help.filter({ hasText: '验收专用' }).waitFor()
  assert.match(await help.innerText(), /6 次 Codex 生图/)
  assert.equal(await button('切回单人模式').count(), 0)
  assert.ok(await button('双方案').isDisabled())
  await button('指定成员').click()
  await page.getByRole('option', { name: /Emma/ }).click()
  await page.locator('.team-recipient').filter({ hasText: '@Emma' }).waitFor()

  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const hash = (data) => createHash('sha256').update(data).digest('hex')
  // Split a Unicode character between parts. Whitespace and data URLs are
  // part of the digest, so an HTML roundtrip through DOM parsing would fail.
  function teamPage(increment, options) {
    const source = pageSource(increment, options).replace('<body>', '<body><img src="' + png + '"><!--')
    const start = source.indexOf('<!--') + 4
    return (
      source.slice(0, start) +
      ' '.repeat(PART_BYTES - 1 - Buffer.byteLength(source.slice(0, start))) +
      '礼物-->' +
      source.slice(start)
    )
  }
  async function teamJob(text, previous, recipient) {
    await input.fill(text)
    const prompt = text.trim()
    const [submit] = await Promise.all([waitFor('submit'), button('发送需求').click()])
    assert.equal(submit.status(), 200)
    const { id } = await submit.json()
    const expected = {
      prompt,
      team: true,
      variant: 'A',
      ...(previous ? { previousDigest: hash(previous) } : {}),
      ...(recipient ? { recipient } : {}),
    }
    assert.deepEqual(submit.request().postDataJSON(), expected)
    assert.equal(sqlite.prepare('SELECT prompt FROM desk_jobs WHERE id=?').get(id).prompt, prompt)
    const { job } = await host('poll')
    assert.deepEqual(job, { id, ...expected })
    await latest.locator('.team-turn[data-actor=mike]').first().waitFor()
    return id
  }
  async function deliver(id, html, steps) {
    const bytes = Buffer.from(html)
    const parts = Math.ceil(bytes.length / PART_BYTES)
    for (let index = 0; index < parts; index++) {
      const part = bytes.subarray(index * PART_BYTES, (index + 1) * PART_BYTES).toString('base64')
      assert.ok((await host('put', { id, index, part })).ok)
    }
    const [ack] = await Promise.all([
      waitFor('ack'),
      host('finish', { id, digest: hash(html), parts, steps }),
    ])
    assert.equal(ack.status(), 200)
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM desk_parts').get().n, 0)
    await latest.locator('.team-status[data-status=done]').waitFor()
  }
  const a = teamPage(1),
    b = teamPage(2)
  const firstId = await teamJob('做一个计数器，背景画成手绘水滴', undefined, 'emma')
  const events = createDeskEvents()
  const at = Date.now()
  const step = (id, actor, kind, title, extra = {}) => ({
    id,
    actor,
    kind,
    title,
    at,
    ended: Date.now(),
    status: 'done',
    ...extra,
  })
  events.emit(
    step('plan', 'mike', 'plan', '安排分工', {
      tasks: [
        { actor: 'emma', title: '需求', description: '确认计数器需求' },
        { actor: 'alex', title: '开发', description: '实现加一' },
      ],
    }),
  )
  events.emit(step('brief', 'emma', 'read', '核对计数交互'))
  await page.route('**/api/desk/read', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await host('progress', { id: firstId, phase: 'writing', steps: events.snapshot().steps })
  await page.locator('.planner-task[data-actor=alex]').waitFor()
  await latest.locator('.team-turn[data-actor=emma]').waitFor()
  const image = { id: 'image-1', name: '计数器背景', layer: 'background' }
  const art = step('art', 'alex', 'image', '生成计数器背景')
  events.emit({ ...art, status: 'running', ended: undefined, image })
  await host('progress', { id: firstId, phase: 'writing', steps: events.snapshot().steps })
  await page.locator('.generated-art figure[data-status=running]').waitFor()
  events.emit({ ...art, ended: Date.now(), image: { ...image, src: png, width: 1, height: 1 } })
  await events.flush()
  await host('progress', { id: firstId, phase: 'writing', steps: events.snapshot().steps })
  const figure = page.locator('.generated-art figure')
  await figure.filter({ hasText: '缩略图' }).waitFor()
  assert.equal(await figure.count(), 1)
  assert.match(await figure.locator('img').getAttribute('src'), /^data:image\/webp/)
  await figure.getByRole('button').click()
  await page.getByRole('link', { name: '下载缩略图' }).waitFor()
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await page.route('**/api/desk/part', (route) => route.abort(), { times: 1 })
  await deliver(firstId, a, events.snapshot().steps)
  await page.getByRole('dialog').getByRole('button', { name: '稍后' }).click()
  await help.filter({ hasText: '剩余 1 次' }).waitFor()
  assert.equal(await latest.locator('[data-step-id=art]').count(), 1)
  assert.equal(await latest.locator('img[alt="计数器背景"]').first().getAttribute('src'), png)
  await frame.getByRole('button', { name: '加1' }).click()
  await counter(1).waitFor()
  await latest.locator('.timeline-replay').click()
  await button('结束回放').click()
  await page.reload()
  await counter(1).waitFor()
  assert.equal(await latest.locator('img[alt="计数器背景"]').first().getAttribute('src'), png)
  assert.ok(await button('双方案').isDisabled())
  console.log('PASS · 团队邀请、指定成员、实时计划与生图、缩略图和原图复原、短暂断网重试、回放与刷新')

  const secondId = await teamJob('按钮修改为加二，保留数值', a)
  await deliver(secondId, b, [step('update', 'alex', 'write', '修改计数器')])
  await help.filter({ hasText: '剩余 0 次' }).waitFor()
  await counter(1).waitFor()
  await frame.getByRole('button', { name: '加2' }).click()
  await counter(3).waitFor()
  await chooseVersion(1)
  await counter(1).waitFor()
  await chooseVersion(2)
  await counter(3).waitFor()
  assert.equal(received.filter((r) => r.path.endsWith('/submit') && r.body.team).length, 2)
  assert.deepEqual(errors, [])
  console.log('PASS · 原始字节摘要迭代、仅扣两次、数据继承和团队版本回滚')

  // No invite or prior cookie. A slow status check must not briefly offer
  // the local engine as the default or spend any generation credit.
  await page.context().clearCookies()
  env.FORMA_CODEX_START = String(Date.now())
  const beforePublic = received.length
  const stats = (await host('poll')).stats
  const status = Promise.withResolvers()
  await page.route(
    '**/api/desk/status',
    async (route) => {
      await status.promise
      await route.continue()
    },
    { times: 1 },
  )
  await Promise.all([page.waitForRequest(origin + '/api/desk/status'), page.goto(origin + '/?home')])
  assert.equal(await button('发送需求').count(), 0)
  status.resolve()
  await remoteTeam.waitFor()
  await page.locator('.model-row').filter({ hasText: '免登录' }).waitFor()
  await help.filter({ hasText: '剩余 6 次' }).waitFor()
  assert.equal((await host('poll')).stats.remaining, stats.remaining)
  await button('模型设置').click()
  const settings = page.getByRole('dialog', { name: '模型设置' })
  assert.match(await settings.innerText(), /公开试用截至/)
  assert.doesNotMatch(await settings.innerText(), /专属邀请/)
  assert.equal(await settings.locator('input[type=password]').count(), 0)
  await settings.getByRole('button', { name: '关闭' }).click()
  // Neither request depends on the single-agent vocabulary. The public
  // team must retain line breaks, full-width text and unrecognized details.
  const swapRequest =
    '  用 React 做一个社区衣物交换站「衣来衣往」，背景画成手绘衣架。\n点「收到一件」就多一件衣物，显示累计件数。  '
  const swapRevision = '把「收到一件」换成「收到一包」，每包折算成２件衣物。\n之前收到的衣物仍算在内。'
  const swapPage = (n, label) =>
    teamPage(n, { title: '衣来衣往', key: 'garments', label }).replace(
      '</body>',
      '<script type="application/json" id="forma-backend">{"bags":{"fields":{"count":"number"},"limit":5,"write":"own"}}</script>' +
        '<button id="cloud">登记</button><span id="rows"></span><script>' +
        'formaDB.watch("bags",items=>document.getElementById("rows").textContent=items.map(x=>x.mine?"自有":"共享").join(","));' +
        'document.getElementById("cloud").onclick=()=>formaDB.create("bags",{count:1});</script></body>',
    )
  const swapFirst = swapPage(1, '收到一件')
  const swapSecond = swapPage(2, '收到一包')
  const initial = await teamJob(swapRequest)
  const artStep = events.snapshot().steps.find((s) => s.kind === 'image')
  await deliver(initial, swapFirst, [
    { ...artStep, title: '生成衣架插画', image: { ...artStep.image, name: '衣架插画' } },
  ])
  await help.filter({ hasText: '剩余 5 次' }).waitFor()
  assert.equal(await latest.locator('img[alt="衣架插画"]').first().getAttribute('src'), png)
  await frame.getByRole('button', { name: '收到一件' }).click()
  await counter(1).waitFor()
  await frame.getByRole('button', { name: '登记' }).click()
  await frame.getByText('自有', { exact: true }).waitFor()
  await page.reload()
  await remoteTeam.waitFor()
  await help.filter({ hasText: '剩余 5 次' }).waitFor()
  const revision = await teamJob(swapRevision, swapFirst)
  await deliver(revision, swapSecond, [step('revision', 'alex', 'write', '按包登记衣物')])
  await help.filter({ hasText: '剩余 4 次' }).waitFor()
  await counter(1).waitFor()
  await frame.getByRole('button', { name: '收到一包' }).click()
  await counter(3).waitFor()
  await frame.getByText('自有', { exact: true }).waitFor()
  await button('发布').click()
  await button('立即上线').click()
  const url = await page.getByLabel('作品链接').inputValue()
  assert.ok(url.startsWith(origin + '/view.html#app=1.'))
  await button('关闭').click()
  const reader = await openBrowser()
  await reader.goto(url)
  const shared = reader.frameLocator('iframe')
  await shared.getByText('共享', { exact: true }).waitFor()
  await shared.getByRole('button', { name: '登记' }).click()
  await shared.getByText('共享,自有', { exact: true }).waitFor()
  await frame.getByText('自有,共享', { exact: true }).waitFor()
  await reader.close()
  console.log('PASS · 云记录跨版本保留，独立浏览器通过发布链接读写，工作台自动同步')
  assert.equal(
    received.slice(beforePublic).some((r) => r.path.endsWith('/redeem')),
    false,
  )
  assert.equal((await host('poll')).stats.remaining, stats.remaining - 2)
  console.log('PASS · 公开访客免邀请、团队原文新建与迭代、生图、刷新后保留余额及作品数据')

  // Other visitors exhaust the shared daily budget while this tab is open.
  const spend = sqlite.prepare('INSERT INTO guest_generations VALUES(?, ?, NULL, ?, 0)')
  for (let i = 0; i < stats.remaining - 2; i++) spend.run(crypto.randomUUID(), 'other', Date.now())
  await input.fill('增加减一按钮')
  const [denied] = await Promise.all([waitFor('submit'), button('发送需求').click()])
  assert.equal(denied.status(), 429)
  await help.filter({ hasText: '剩余 0 次' }).waitFor()
  await page.getByRole('alert').filter({ hasText: '额度已用完' }).waitFor()
  assert.equal(await input.inputValue(), '增加减一按钮')
  assert.ok(await button('发送需求').isDisabled())
  await page.reload()
  await help.filter({ hasText: '今日额度已用完' }).waitFor()
  await button('切换到本地引擎').click()
  await button('选择模型').filter({ hasText: '本地引擎' }).waitFor()
  env.FORMA_CODEX_START = String(Date.now() - 8 * 86400000)
  await page.goto(origin + '/?home')
  await help.filter({ hasText: '公开试用已结束' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS · 全站额度耗尽、保留草稿和作品、切换本地、试用到期')
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
  sqlite.close()
}
