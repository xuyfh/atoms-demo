import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { chromium } from 'playwright'

const app = new URL(process.env.APP_URL || 'http://127.0.0.1:4173/')
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(app.hostname), '工作区测试仅访问本机')
assert.ok(['http:', 'https:'].includes(app.protocol))
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
const mock = createServer()
const errors = []
const timeout = 8500

// A real open HTTP response lets the test pause between events. Only static
// GETs go to the app server. All model traffic stays on an ephemeral port.
try {
  mock.listen(0, '127.0.0.1')
  await once(mock, 'listening')
  const url = new URL(app.pathname, 'http://127.0.0.1:' + mock.address().port)
  const config = new URL('./api/config', url).pathname
  const generate = new URL('./api/generate', url).pathname
  const context = await browser.newContext({
    viewport: { width: 1440, height: 860 },
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(timeout)
  let expecting = false
  let capabilities = { models: [], codex: true, team: true }
  context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)))
  await context.routeWebSocket('**/*', (socket) => socket.close())
  await context.route('**/*', async (route) => {
    const req = route.request()
    const target = new URL(req.url())
    if (target.origin === url.origin) {
      if (req.method() === 'POST' && target.pathname === generate && expecting) {
        expecting = false
        return route.continue()
      }
      if (req.method() === 'GET') {
        if (target.pathname === config) return route.fulfill({ json: capabilities })
        if (!target.pathname.includes('/api/')) {
          const asset = new URL(app)
          asset.pathname = target.pathname
          asset.search = target.search
          const response = await context.request.get(asset.href, { maxRedirects: 0 })
          if (response.status() < 300) return route.fulfill({ response })
        }
      }
    }
    errors.push('意外请求 · ' + req.method() + ' ' + target.pathname)
    return route.abort()
  })

  const page = await context.newPage()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const input = page.getByLabel('应用需求')
  const queued = (text) => page.locator('.queued-message').filter({ hasText: text })
  const workspace = page.locator('.build-workspace')
  const view = (name) => page.locator('.build-workspace[data-view=' + name + ']').waitFor()
  const follow = workspace.locator('.build-follow')
  const task = (state) => workspace.locator('.planner-task[data-actor=alex][data-status=' + state + ']')
  const ready = page.getByRole('dialog', { name: '你的 app 已准备好上线', exact: true })
  const preview = page.frameLocator('.sheet iframe')
  const timeline = page.locator('.timeline[data-team=true]').last()
  const artifacts = page.locator('.artifact')
  const prompt = '帮我做一个圣诞互动抽奖小游戏'
  const html = (name) =>
    '<!doctype html><html><head><title>' +
    name +
    '</title></head><body><h1>' +
    name +
    '</h1><button id="draw">拆礼盒</button><output id="total"></output><script>' +
    'const out=document.querySelector("output");out.textContent=localStorage.getItem("n")||"0";' +
    'document.querySelector("button").onclick=()=>{out.textContent=String(+out.textContent+1);localStorage.setItem("n",out.textContent)}' +
    '</script></body></html>'
  const frame = (event) => JSON.stringify(event) + '\n'
  const step = (id, actor, kind, title, extra = {}) => {
    const now = Date.now()
    return frame({
      type: 'step',
      step: {
        id,
        actor,
        kind,
        title,
        at: now,
        status: 'done',
        ...(extra.status === 'running' ? {} : { ended: now }),
        ...extra,
      },
    })
  }
  const result = (html) => frame({ type: 'result', html, model: 'Codex CLI · 团队' })
  const assignment = { actor: 'alex', title: '制作圣诞抽奖页', description: '首屏可拆礼盒，防止连点。' }
  const plan = () => step('plan', 'mike', 'plan', '创建任务', { tasks: [assignment] })
  const begin = () =>
    step('alex', 'alex', 'delegate', assignment.title, { status: 'running', detail: assignment.description })
  const handoff = () =>
    step('alex', 'alex', 'delegate', assignment.title, { detail: '抽奖页面已完成。' }) +
    step('delivery', 'alex', 'message', '抽奖页面已完成。', { handoff: true })
  const review = () =>
    step('review', 'mike', 'message', '已复核抽奖页面。', { handoff: true }) +
    step('check', undefined, 'check', '检查 index.html')

  async function start() {
    await page.goto(new URL('?home', url).href)
    await button('选择模型').filter({ hasText: 'Codex CLI' }).waitFor()
    await button('更多输入选项').click()
    const toggle = page.getByRole('switch', { name: '团队模式' })
    if ((await toggle.getAttribute('aria-checked')) === 'true') await page.keyboard.press('Escape')
    else await toggle.click()
    await input.fill(prompt)
    return request(prompt, () => button('发送需求').click())
  }
  async function request(text, trigger, previous) {
    expecting = true
    const [[req, response]] = await Promise.all([
      once(mock, 'request', { signal: AbortSignal.timeout(timeout) }),
      trigger(),
    ])
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    assert.equal(req.headers.accept, 'application/x-ndjson')
    assert.equal(body.provider, 'codex')
    assert.equal(body.team, true)
    assert.equal(body.prompt, text)
    assert.equal(body.previous, previous)
    response.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' })
    response.flushHeaders()
    return response
  }
  async function enqueue(text) {
    await input.fill(text)
    await input.press('Enter')
    await queued(text).waitFor()
    assert.equal(await input.inputValue(), '')
  }

  const reply = await start()
  await view('preview')
  await workspace.locator('.build-skeleton').waitFor()
  assert.equal(await follow.getAttribute('aria-checked'), 'true')
  reply.write(plan())
  await view('planner')
  await task('waiting').getByText(assignment.title).waitFor()
  await timeline.locator('.team-mention').filter({ hasText: '@Alex' }).waitFor()
  await button('预览').click()
  await view('preview')
  assert.equal(await follow.getAttribute('aria-checked'), 'false')
  await timeline.locator('.team-plan-action').click()
  await view('planner')
  reply.write(begin())
  await task('running').waitFor()
  await follow.click()
  await view('preview')
  const design = '墨绿底，三只红色礼盒，轻触揭晓结果。'
  reply.write(step('design', 'alex', 'write', '写入文件 DESIGN.md', { detail: design }))
  await view('code')
  await workspace.locator('.build-files pre').filter({ hasText: design }).waitFor()
  reply.write(
    step('art', 'alex', 'tool', '使用内置插画 winter-sky.avif', { illustration: 'winter-sky.avif' }),
  )
  await view('assets')
  await workspace.getByRole('img', { name: '冬夜雪村' }).waitFor()
  reply.write(
    step('cli', 'alex', 'command', '在终端中运行命令', { detail: 'node --check -\n脚本检查通过。' }),
  )
  await view('terminal')
  await workspace
    .getByRole('log')
    .getByText(/脚本检查通过/)
    .waitFor()
  // A transparent 8 × 6 WebP from a blank browser canvas. Generation is mocked.
  const src =
    'data:image/webp;base64,UklGRk4AAABXRUJQVlA4WAoAAAAQAAAABwAABQAAQUxQSA8AAAABBxAREQAIwv+2iYj+hwAAVlA4IBgAAAAwAQCdASoIAAYAAUAmJaQAA3AA/v02aAA='
  const image = { id: 'image-1', name: '雪地场景' }
  const drawing = (extra) => step('art1', 'alex', 'image', '生成图片 · 雪地场景', { image, ...extra })
  reply.write(drawing({ status: 'running' }))
  await view('assets')
  const gallery = workspace.getByRole('region', { name: '图片生成记录' })
  const imageAction = timeline.locator('li[data-kind=image]').first()
  await gallery.getByText('正在生成图片').waitFor()
  await imageAction.waitFor()
  assert.equal(await gallery.locator('img').count(), 0)
  assert.equal(await imageAction.locator('img').count(), 0)
  await button('代码').click()
  reply.write(drawing({ image: { ...image, src, width: 8, height: 6 } }))
  await imageAction.locator('summary img').waitFor()
  assert.equal(await workspace.getAttribute('data-view'), 'code')
  await follow.click()
  await view('assets')
  const completed = gallery.getByRole('img', { name: image.name })
  assert.equal(
    await completed.evaluate(async (el) => {
      await el.decode()
      return el.naturalWidth
    }),
    8,
  )
  await page.setViewportSize({ width: 375, height: 722 })
  await button('作品').click()
  assert.ok(await gallery.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await completed.click()
  const lightbox = page.getByRole('dialog', { name: image.name })
  await lightbox.waitFor()
  const save = lightbox.getByRole('link', { name: '下载图片' })
  assert.equal(await save.getAttribute('href'), src)
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()])
  assert.equal(await download.failure(), null)
  assert.equal(download.suggestedFilename(), 'image-1.webp')
  await page.keyboard.press('Escape')
  await lightbox.waitFor({ state: 'hidden' })
  assert.equal(await follow.getAttribute('aria-checked'), 'false')
  await follow.click()
  reply.write(
    step('art2', 'alex', 'image', '生成图片 · 礼盒', {
      status: 'failed',
      detail: '生图请求失败',
      image: { id: 'image-2', name: '礼盒' },
    }),
  )
  await gallery.getByText('生图请求失败').waitFor()
  assert.equal(await gallery.locator('img').count(), 1)
  await page.setViewportSize({ width: 1440, height: 860 })
  assert.equal(await timeline.locator('li[data-kind=image]').count(), 2)
  reply.write(step('final-check', 'alex', 'command', '在终端中运行命令'))
  await view('terminal')
  reply.write(handoff() + frame({ type: 'draft', html: html('仅供调试的草稿') }))
  await view('preview')
  await preview.getByRole('heading', { name: '仅供调试的草稿' }).waitFor()
  await preview.locator('#draw').click()
  assert.equal(await preview.locator('#total').innerText(), '1')
  assert.equal(await artifacts.count(), 0)
  assert.equal(await ready.count(), 0)
  await timeline.locator('.team-plan-action').click()
  await task('done').waitFor()
  const game = html('圣诞礼盒')
  reply.end(review() + result(game))
  await ready.waitFor()
  await button('稍后').click()
  await ready.waitFor({ state: 'hidden' })
  await preview.getByRole('heading', { name: '圣诞礼盒' }).waitFor()
  assert.equal(await preview.locator('#total').innerText(), '0')
  assert.equal(await artifacts.count(), 1)
  await page.reload()
  await preview.getByRole('heading', { name: '圣诞礼盒' }).waitFor()
  await imageAction.locator('summary').click()
  await imageAction.getByRole('button', { name: '查看大图 · 雪地场景' }).click()
  await lightbox.waitFor()
  await lightbox.getByRole('button', { name: '关闭' }).click()
  console.log('PASS · 生成素材、暂停跟随、预览与下载、失败状态、刷新后历史记录')
  assert.equal(await artifacts.count(), 1)
  assert.equal(await ready.count(), 0)
  console.log('PASS · 骨架、单人派工、暂停跟随、设计与终端、临时预览隔离、交付后发布提示和刷新')

  const first = await start()
  first.write(plan() + begin())
  const remove = '跳过这条测试消息'
  const secondText = '增加抽奖记录'
  const thirdText = '优化手机布局'
  await enqueue(remove)
  await enqueue(secondText)
  await enqueue(thirdText)
  await queued(remove).getByRole('button', { name: '移出队列' }).click()
  await queued(remove).waitFor({ state: 'hidden' })
  const second = await request(secondText, () => first.end(handoff() + review() + result(game)), game)
  assert.equal(await ready.count(), 0)
  await queued(thirdText).waitFor()
  const log = html('圣诞礼盒与记录')
  const third = await request(
    thirdText,
    () => second.end(plan() + begin() + handoff() + review() + result(log)),
    log,
  )
  third.end(plan() + begin() + handoff() + review() + result(html('移动版圣诞礼盒')))
  await workspace.waitFor({ state: 'hidden' })
  await preview.getByRole('heading', { name: '移动版圣诞礼盒' }).waitFor()
  assert.equal(await artifacts.count(), 3)
  assert.equal(await page.locator('.queued-message').count(), 0)
  console.log('PASS · 回车排队、移除消息、串行执行和连续传递上一版')

  for (const status of ['cancelled', 'failed']) {
    const active = await start()
    active.write(plan() + begin())
    await enqueue('中断后不应自动执行')
    if (status === 'cancelled') {
      await Promise.all([
        once(active, 'close', { signal: AbortSignal.timeout(timeout) }),
        button('停止生成').click(),
      ])
    } else active.end(frame({ type: 'error', error: '测试中断' }))
    await timeline.locator('.team-status[data-status=' + status + ']').waitFor()
    await workspace.waitFor({ state: 'hidden' })
    assert.equal(await artifacts.count(), 0)
    assert.equal(await ready.count(), 0)
  }
  console.log('PASS · 停止与失败时均不自动执行下一条')

  const invalid = await start()
  invalid.end(
    plan() +
      begin() +
      drawing({ image: { ...image, src: 'https://invalid.invalid/asset.webp', width: 8, height: 6 } }),
  )
  await timeline.locator('.team-status[data-status=failed]').waitFor()
  assert.equal(await timeline.locator('li[data-kind=image]').count(), 0)
  console.log('PASS · 外部图片链接不会进入工作区或时间线')

  // Exercise bundled examples even when neither a CLI nor a remote model is available.
  capabilities = { models: [] }
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(new URL('?example=christmas', url).href)
  const village = preview.locator('img.village')
  await village.waitFor()
  assert.equal(
    await village.evaluate(async (image) => {
      await image.decode()
      return image.naturalWidth
    }),
    1536,
  )
  const gifts = preview.locator('button.gift')
  assert.equal(await gifts.count(), 3)
  const chosen = gifts.nth(1)
  const resultDialog = preview.locator('dialog#result')
  await chosen.click()
  assert.equal(await preview.locator('.gift:disabled').count(), 3)
  assert.equal(await resultDialog.isVisible(), false)
  await resultDialog.waitFor()
  const award = await resultDialog.locator('#award').innerText()
  assert.ok(award.trim())
  await resultDialog.locator('#again').click()
  await resultDialog.waitFor({ state: 'hidden' })
  await preview.locator('.gift:focus').waitFor()
  assert.equal(await chosen.evaluate((el) => el.matches(':focus')), true)
  assert.equal(await preview.locator('.gift:enabled').count(), 3)
  await page.reload()
  await preview.locator('#history').click()
  const rows = preview.locator('dialog#records li')
  await rows.first().waitFor()
  assert.equal(await rows.count(), 1)
  assert.ok((await rows.first().innerText()).includes(award))
  console.log('PASS · 静态圣诞场景、三份礼盒互斥、揭晓、再抽焦点和刷新后记录')

  await page.clock.install()
  await page.goto(new URL('?example=christmas&version=1', url).href)
  const recording = page.locator('article[data-current=true] .timeline[data-team=true][data-recorded=true]')
  await preview.locator('#go').waitFor()
  await recording.locator('.timeline-replay').click()
  await view('preview')
  await workspace.locator('.build-skeleton').waitFor()
  // The recording creates its plan at 29.32s, then Alex starts at 73.09s.
  await page.clock.fastForward(8000)
  await view('planner')
  await task('waiting').waitFor()
  assert.equal(await workspace.locator('.planner-task').count(), 1)
  assert.equal(await follow.getAttribute('aria-checked'), 'true')
  await button('结束回放').click()
  await workspace.waitFor({ state: 'detached' })
  await preview.locator('#go').waitFor()
  await recording.locator('.team-status[data-status=done]').waitFor()
  await button('试玩三色礼盒精修版').click()
  await village.waitFor()
  await page.locator('article[data-current=false] .timeline-replay').click()
  await view('preview')
  await button('结束回放').click()
  await preview.locator('#go').waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS · 真实录制回放时自动跟随计划器，结束后恢复原版预览，无外部请求')

  await page.goto(new URL('?example=christmas-ai', url).href)
  const artwork = preview.locator('main img').first()
  await artwork.waitFor()
  const scene = await artwork.getAttribute('src')
  assert.match(scene, /^data:image\/webp;base64,/)
  assert.equal(await recording.locator('.timeline-image').getAttribute('src'), scene)
  await recording.locator('.timeline-replay').click()
  await view('preview')
  // The real worker started at 105s and delivered the scene at 244s.
  await page.clock.fastForward(28000)
  await view('assets')
  await workspace.locator('.artwork-pending').waitFor()
  assert.equal(await recording.locator('.timeline-image').count(), 0)
  await page.clock.fastForward(35500)
  const picture = workspace.locator('.artwork-thumbnail img')
  await picture.waitFor()
  assert.equal(await picture.getAttribute('src'), scene)
  assert.equal(
    await picture.evaluate(async (img) => {
      await img.decode()
      return img.naturalWidth
    }),
    946,
  )
  await page.clock.fastForward(20500)
  await view('preview')
  await artwork.waitFor()
  assert.equal(await artwork.getAttribute('src'), scene)
  await button('结束回放').click()
  await workspace.waitFor({ state: 'detached' })
  await button('发布').click()
  await button('立即上线').click()
  assert.match(await page.getByRole('dialog').getByRole('textbox').inputValue(), /#sample=1\.snow-1$/)
  await page.goto(new URL('view.html#sample=1.snow-1', url).href)
  const shared = page.frameLocator('iframe')
  await shared.locator('#play').waitFor()
  assert.equal(await shared.locator('main img').getAttribute('src'), scene)
  await shared.locator('#play').click()
  await shared.locator('#play').evaluate((el) => el.click())
  await page.clock.fastForward(1300)
  await shared.locator('#reward').waitFor()
  const prize = await shared.locator('#prize').innerText()
  await page.reload()
  assert.equal(await shared.locator('#prize').innerText(), prize)
  await shared.locator('#history').click()
  assert.equal(await shared.locator('#list li').count(), 1)
  assert.deepEqual(errors, [])
  console.log('PASS · 生图实录按时间展示，素材与交付和独立分享页一致，连续点击和刷新只记一次')
} finally {
  mock.closeAllConnections()
  mock.close()
  await browser.close()
}
