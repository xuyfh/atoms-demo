import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { chromium } from 'playwright'
import sharp from 'sharp'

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

  const layers = [
    { id: 'image-1', name: '场景背景', layer: 'background' },
    { id: 'image-2', name: '透明道具', layer: 'props', columns: 3, rows: 1 },
    { id: 'image-3', name: '奖品图集', layer: 'prizes', columns: 3, rows: 2 },
  ]
  const layerStep = (i, status = 'running', extra = {}) =>
    step('layer' + i, 'alex', 'image', '生成图片 · ' + (extra.name ?? layers[i].name), {
      status,
      image: { ...layers[i], ...extra },
    })
  const paint = async (height, color = '#df3232ff') => {
    const webp = await sharp({ create: { width: 24, height, channels: 4, background: '#00000000' } })
      .composite([
        {
          input: { create: { width: 6, height: 6, channels: 4, background: color } },
          left: 9,
          top: height - 7,
        },
      ])
      .webp({ lossless: true })
      .toBuffer()
    return { width: 24, height, src: 'data:image/webp;base64,' + webp.toString('base64') }
  }
  const props = await paint(8)
  const prizes = await paint(16)
  const layered = await start()
  layered.write(plan() + begin() + layerStep(0) + layerStep(1) + layerStep(2))
  await view('assets')
  await gallery.locator('.artwork-pending').nth(2).waitFor()
  assert.deepEqual(await gallery.locator('.artwork-layer').allTextContents(), [
    '背景',
    '前景道具透明图集 · 3 格',
    '奖品透明图集 · 6 格',
  ])
  assert.equal(await gallery.locator('img').count(), 0)
  layered.write(layerStep(2, 'done', prizes))
  const prizeArt = gallery.getByRole('button', { name: '查看大图 · 奖品图集' })
  await prizeArt.waitFor()
  assert.equal(await gallery.locator('.artwork-pending').count(), 2)
  assert.match(await prizeArt.evaluate((el) => getComputedStyle(el).backgroundImage), /conic-gradient/)
  layered.write(layerStep(0, 'done', { src, width: 8, height: 6 }) + layerStep(1, 'done', props))
  await gallery.locator('.artwork-thumbnail').nth(2).waitFor()
  assert.equal(await timeline.locator('li[data-kind=image]').count(), 3)
  await page.setViewportSize({ width: 375, height: 722 })
  await button('作品').click()
  assert.ok(await gallery.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await prizeArt.click()
  const dialog = page.getByRole('dialog', { name: '奖品图集' })
  await dialog.getByRole('button', { name: '查看第 5 格' }).click()
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
  const [chip] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('link', { name: '下载单格' }).click(),
  ])
  assert.equal(chip.suggestedFilename(), 'image-3-5.png')
  const { data, info } = await sharp(await chip.path())
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height, info.channels], [8, 8, 4])
  assert.equal(data[3], 0)
  assert.deepEqual([...data.subarray(36, 40)], [223, 50, 50, 255])
  await dialog.getByRole('button', { name: '整张' }).click()
  assert.equal(await dialog.getByRole('link', { name: '下载图片' }).getAttribute('href'), prizes.src)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 860 })
  const layeredPage = html('分层抽奖').replace(
    '<body>',
    '<body>' +
      [src, props.src, prizes.src]
        .map((s, i) => '<img hidden alt="' + layers[i].name + '" src="' + s + '">')
        .join(''),
  )
  layered.end(handoff() + review() + result(layeredPage))
  await ready.waitFor()
  await button('稍后').click()
  await page.reload()
  await button('素材').click()
  const assets = page.locator('.studio-assets')
  await assets.getByRole('button', { name: '查看大图 · 奖品图集' }).click()
  await dialog.getByRole('button', { name: '查看第 6 格' }).click()
  await dialog.getByRole('button', { name: '关闭' }).click()
  await button('列表视图').click()
  await assets.getByRole('button', { name: '查看大图 · 透明道具' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '查看第 3 格' }).waitFor()
  await page.keyboard.press('Escape')
  console.log('PASS · 并行图层乱序到达、窄屏棋盘格、透明单格 PNG 导出与版本素材浏览')

  // Reused images do not create a second set of generation events.
  await button('更多输入选项').click()
  await page.getByRole('switch', { name: '团队模式' }).click()
  const reuseText = '保留原图修改标题'
  await input.fill(reuseText)
  const reuse = await request(reuseText, () => button('发送需求').click(), layeredPage)
  reuse.write(plan() + begin())
  await workspace.getByRole('button', { name: '素材' }).click()
  const prizeButton = assets.getByRole('button', { name: '查看大图 · 奖品图集' })
  await prizeButton.waitFor()
  reuse.end(handoff() + review() + result(layeredPage.replaceAll('分层抽奖', '沿用旧图')))
  await preview.getByRole('heading', { name: '沿用旧图' }).waitFor()
  await button('素材').click()
  await prizeButton.waitFor()
  assert.equal(await timeline.locator('li[data-kind=image]').count(), 0)
  await button('代码').click()
  await button('编辑代码').click()
  const editor = page.getByLabel('HTML 源码')
  // Keep the old alt, but replace this image and move the other sheet to a different position.
  const edited = (await editor.inputValue())
    .replace(props.src, (await paint(12)).src)
    .replace('<body>', '<body><img hidden src="' + src + '">')
    .replaceAll('沿用旧图', '调整排版')
  await editor.fill(edited)
  await button('保存版本').click()
  await preview.getByRole('heading', { name: '调整排版' }).waitFor()
  await button('素材').click()
  await prizeButton.waitFor()
  assert.equal(await assets.getByRole('button', { name: '查看大图 · 透明道具' }).count(), 0)
  await button('克隆').last().click()
  await preview.getByRole('heading', { name: '调整排版' }).waitFor()
  await page.reload()
  await button('素材').click()
  await prizeButton.click()
  await dialog.getByRole('button', { name: '查看第 5 格' }).click()
  await dialog.getByRole('link', { name: '下载单格' }).waitFor()
  assert.equal(await page.locator('.timeline').count(), 0)
  await page.keyboard.press('Escape')
  console.log('PASS · 续改、手动编辑和克隆后保留原图分格，替换图不沿用旧信息，不复制执行记录')

  // The two side extensions are merged into one panoramic background layer.
  const splitLayers = [
    layers[0],
    { ...layers[1], layer: 'boxes', name: '礼盒盒身' },
    { ...layers[1], id: 'image-3', layer: 'lids', name: '独立盒盖' },
    { ...layers[2], id: 'image-4' },
  ]
  // Keep the fixture generated in memory. Uncompressed PNG exercises a real
  // multi-megabyte layer, draft and result delivered across many HTTP reads.
  const panorama = await sharp({ create: { width: 2560, height: 720, channels: 3, background: '#1d3855' } })
    .png({ compressionLevel: 0 })
    .toBuffer()
  assert.ok(panorama.length > 5 * 1024 * 1024)
  const pieces = [
    { src: 'data:image/png;base64,' + panorama.toString('base64'), width: 2560, height: 720 },
    props,
    await paint(8, '#34a453ff'),
    prizes,
  ]
  const split = await start()
  split.write(plan() + begin() + splitLayers.map((layer, i) => layerStep(i, 'running', layer)).join(''))
  await gallery.locator('.artwork-pending').nth(3).waitFor()
  assert.deepEqual(await gallery.locator('.artwork-layer').allTextContents(), [
    '背景',
    '盒身透明图集 · 3 格',
    '盒盖透明图集 · 3 格',
    '奖品透明图集 · 6 格',
  ])
  for (const [index, i] of [2, 0, 3, 1].entries()) {
    split.write(layerStep(i, 'done', { ...splitLayers[i], ...pieces[i] }))
    await gallery.getByRole('button', { name: '查看大图 · ' + splitLayers[i].name }).waitFor()
    assert.equal(await gallery.locator('.artwork-pending').count(), 3 - index)
  }
  async function checkPanorama(image) {
    const details = await image.evaluate(async (el) => {
      await el.decode()
      return [el.naturalWidth, el.naturalHeight, getComputedStyle(el).objectFit]
    })
    assert.deepEqual(details, [2560, 720, 'contain'])
  }
  async function originalPng(trigger, filename) {
    const [file] = await Promise.all([page.waitForEvent('download'), trigger.click()])
    assert.equal(file.suggestedFilename(), filename)
    assert.ok(panorama.equals(await readFile(await file.path())))
  }
  await checkPanorama(timeline.locator('[data-layer=background] summary img'))
  await gallery.getByText('2560 × 720 · PNG').waitFor()
  async function checkPair(panel) {
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await checkPanorama(panel.locator('[data-layer=background] img'))
    const tile = (layer) =>
      panel
        .locator('[data-layer=' + layer + '] img')
        .first()
        .boundingBox()
    const [lid, box] = await Promise.all([tile('lids'), tile('boxes')])
    assert.ok(
      lid &&
        box &&
        lid.y + lid.height <= box.y &&
        lid.x === box.x &&
        lid.width === box.width &&
        lid.height === box.height,
    )
  }
  await checkPair(gallery)
  await page.setViewportSize({ width: 320, height: 568 })
  await button('作品').click()
  await checkPair(gallery)
  await gallery.getByRole('button', { name: '查看大图 · 场景背景' }).click()
  const full = page.getByRole('dialog', { name: '场景背景' })
  await checkPanorama(full.getByRole('img', { name: '场景背景' }))
  await full.getByText('2560 × 720 · PNG').waitFor()
  await originalPng(full.getByRole('link', { name: '下载图片' }), 'image-1.png')
  assert.ok(await full.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await page.keyboard.press('Escape')
  for (const i of [1, 2]) {
    const { name, id } = splitLayers[i]
    await gallery.getByRole('button', { name: '查看大图 · ' + name }).click()
    const sheet = page.getByRole('dialog', { name })
    await sheet.getByRole('button', { name: '查看第 2 格' }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      sheet.getByRole('link', { name: '下载单格' }).click(),
    ])
    assert.equal(download.suggestedFilename(), id + '-2.png')
    const rgba = await sharp(await download.path())
      .raw()
      .toBuffer()
    assert.equal(rgba[3], 0)
    assert.deepEqual([...rgba.subarray(36, 40)], i === 1 ? [223, 50, 50, 255] : [52, 164, 83, 255])
    await page.keyboard.press('Escape')
  }
  await page.setViewportSize({ width: 1440, height: 860 })
  // The generated source can reference the layers in a different order.
  const fourImages = [3, 2, 1, 0].map((i) => '<img hidden alt="" src="' + pieces[i].src + '">').join('')
  const fullPage = html('分离盒盖').replace('<body>', '<body>' + fourImages)
  if ((await follow.getAttribute('aria-checked')) === 'false') await follow.click()
  split.write(handoff() + frame({ type: 'draft', html: fullPage }))
  await view('preview')
  await preview.getByRole('heading', { name: '分离盒盖' }).waitFor()
  assert.equal(
    await preview
      .locator('img')
      .last()
      .evaluate(async (el) => {
        await el.decode()
        return el.naturalWidth
      }),
    2560,
  )
  split.end(review() + result(fullPage))
  await ready.waitFor()
  await button('稍后').click()
  await page.reload()
  await button('素材').click()
  await assets.locator('.asset-inspect').nth(3).waitFor()
  await checkPair(assets)
  await originalPng(assets.getByRole('button', { name: '下载 场景背景 为 PNG' }), '场景背景.png')
  await page.setViewportSize({ width: 320, height: 568 })
  await button('作品').click()
  await checkPair(assets)
  assert.ok(
    await assets.locator('.asset-card:has(.asset-inspect)').evaluateAll((cards) =>
      cards.every((card) => {
        const label = card.querySelector('.asset-caption b').getBoundingClientRect()
        return (
          label.width > 0 && label.right <= card.querySelector('.asset-inspect').getBoundingClientRect().left
        )
      }),
    ),
  )
  await page.setViewportSize({ width: 1440, height: 860 })
  await page.getByLabel('搜索素材').fill('盒盖')
  assert.equal(await assets.locator('.asset-card').count(), 1)
  console.log('PASS · 高清全景跨帧传输、草稿和持久化，下载 PNG 与原图逐字节一致，盒盖与盒身分别下载透明单格')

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
    active.write(plan() + begin() + layerStep(0) + layerStep(1) + layerStep(2))
    await gallery.locator('.artwork-pending').nth(2).waitFor()
    await enqueue('中断后不应自动执行')
    if (status === 'cancelled') {
      await Promise.all([
        once(active, 'close', { signal: AbortSignal.timeout(timeout) }),
        button('停止生成').click(),
      ])
    } else active.end(frame({ type: 'error', error: '测试中断' }))
    await timeline.locator('.team-status[data-status=' + status + ']').waitFor()
    assert.equal(await timeline.locator('li[data-kind=image][data-status=' + status + ']').count(), 3)
    assert.equal(await timeline.locator('li[data-kind=image] img').count(), 0)
    await workspace.waitFor({ state: 'hidden' })
    assert.equal(await artifacts.count(), 0)
    assert.equal(await ready.count(), 0)
  }
  console.log('PASS · 停止与失败时均不自动执行下一条')

  const damaged = await start()
  damaged.write(
    plan() +
      begin() +
      layerStep(0, 'done', { width: 8, height: 6, src: 'data:image/webp;base64,YWJj' }) +
      layerStep(1, 'cancelled') +
      layerStep(2, 'done', { ...prizes, width: 48, height: 32 }),
  )
  await gallery.getByText('图片无法预览').waitFor()
  await timeline.getByLabel('图片无法预览').waitFor()
  await gallery.locator('[data-layer=props]').getByText('已停止').waitFor()
  await prizeArt.click()
  await dialog.getByText('图集尺寸不符，无法分格。').waitFor()
  assert.ok(await dialog.getByRole('button', { name: '查看第 1 格' }).isDisabled())
  await page.keyboard.press('Escape')
  damaged.end(frame({ type: 'error', error: '测试中断' }))
  await timeline.locator('.team-status[data-status=failed]').waitFor()
  console.log('PASS · 取消和不可解码的图层显示错误，实际尺寸不符时禁止单格导出')

  for (const malformed of [
    drawing({ image: { ...image, src: 'https://invalid.invalid/asset.webp', width: 8, height: 6 } }),
    layerStep(0, 'done', { width: 8, height: 6, src: 'data:image/png;base64,AA==http://invalid.invalid/' }),
    layerStep(0, 'done', { width: 8, height: 6, src: 'data:image/svg+xml;base64,YWJj' }),
    layerStep(1, 'done', { ...props, width: 23 }),
    layerStep(2, 'done', { ...prizes, rows: 1 }),
    layerStep(0, 'running', { columns: 2, rows: 1 }),
    layerStep(2, 'running', prizes),
    layerStep(2, 'running', { layer: 'mystery' }),
    layerStep(1, 'running', { layer: 'boxes', rows: 2 }),
    layerStep(1, 'running', { layer: 'lids', rows: 0 }),
  ]) {
    const invalid = await start()
    invalid.end(plan() + begin() + malformed)
    await timeline.locator('.team-status[data-status=failed]').waitFor()
    assert.equal(await timeline.locator('li[data-kind=image]').count(), 0)
  }
  console.log('PASS · 外部图片链接、提前返回的图片、非正方格图集不会进入工作区或时间线')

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
  await button('暂停回放').click()
  const scrub = page.getByRole('slider', { name: '回放进度' })
  await scrub.fill('110000')
  await workspace.locator('.artwork-pending').waitFor()
  await page.clock.fastForward(42000)
  assert.equal(await recording.locator('.timeline-image').count(), 0)
  assert.equal(await workspace.locator('iframe').count(), 0)
  await scrub.fill('245000')
  await picture.waitFor()
  assert.equal(await picture.getAttribute('src'), scene)
  await button('继续回放').click()
  await page.clock.fastForward(22500)
  await artwork.waitFor()
  await scrub.press('Home')
  await workspace.locator('.build-skeleton').waitFor()
  assert.equal(await recording.locator('.timeline-image').count(), 0)
  await page.setViewportSize({ width: 375, height: 722 })
  await scrub.waitFor()
  const bar = await scrub.boundingBox()
  for (const fraction of [0.75, 0.35]) {
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2)
    await page.mouse.down()
    await page.mouse.move(bar.x + bar.width * fraction, bar.y + bar.height / 2, { steps: 8 })
    await page.mouse.up()
    const actual = await scrub.evaluate((el) => el.valueAsNumber / Number(el.max))
    assert.ok(Math.abs(actual - fraction) < 0.05)
    assert.ok(Math.abs((await scrub.boundingBox()).y - bar.y) < 2)
    assert.equal(await recording.locator('.timeline-image').count(), fraction > 0.5 ? 1 : 0)
  }
  await page.setViewportSize({ width: 1440, height: 860 })
  await scrub.press('End')
  await artwork.waitFor()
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

  await page.goto(new URL('?example=layers', url).href)
  await preview.locator('.gift').last().waitFor()
  const sources = await preview.locator('main > img').evaluateAll((imgs) => imgs.map((img) => img.src))
  assert.equal(new Set(sources).size, 3)
  await recording.locator('.timeline-replay').click()
  await button('暂停回放').click()
  // The real run launched all three workers together, then each finished separately.
  for (const [ms, count] of [
    [120000, 0],
    [195000, 1],
    [210000, 2],
    [225000, 3],
  ]) {
    await scrub.fill(String(ms))
    await view('assets')
    const thumbs = gallery.locator('.artwork-thumbnail img')
    if (count) await thumbs.nth(count - 1).waitFor()
    assert.equal(await gallery.locator('.artwork-pending').count(), 3 - count)
    assert.ok(
      (await thumbs.evaluateAll((imgs) => imgs.map((img) => img.src))).every((src, i) => src === sources[i]),
    )
    assert.equal(await thumbs.count(), count)
  }
  // Opening artwork pins the playhead, even beyond the remaining run time.
  // Resuming should keep automatic workspace navigation enabled.
  const prizeStep = recording.locator('li[data-layer=prizes]')
  await prizeStep.locator('summary').click()
  for (const trigger of [prizeArt, prizeStep.locator('.artwork-thumbnail')]) {
    await button('继续回放').click()
    await button('暂停回放').waitFor()
    await trigger.click()
    await dialog.getByRole('button', { name: '查看第 4 格' }).click()
    const playhead = recording.locator('.timeline-scrub input')
    const position = await playhead.inputValue()
    await page.clock.fastForward(80000)
    assert.ok(await dialog.isVisible())
    await page.setViewportSize({ width: 568, height: 320 })
    assert.ok(await dialog.isVisible())
    assert.ok(await dialog.evaluate((el) => el.scrollHeight <= el.clientHeight))
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('link', { name: '下载单格' }).click(),
    ])
    assert.equal(download.suggestedFilename(), 'image-3-4.png')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1440, height: 860 })
    await button('继续回放').waitFor()
    await page.clock.fastForward(1000)
    assert.equal(await scrub.inputValue(), position)
    assert.equal(await follow.getAttribute('aria-checked'), 'true')
  }
  await button('继续回放').click()
  await page.clock.fastForward(1000)
  assert.ok(Number(await scrub.inputValue()) > 225000)
  console.log('PASS · 在回放素材页和时间线放大图片时暂停计时，单格可下载，手动恢复后继续跟随')
  await scrub.fill('260000')
  await view('preview')
  await preview.locator('.gift').last().waitFor()
  await button('结束回放').click()
  await workspace.waitFor({ state: 'detached' })
  await button('发布').click()
  await button('立即上线').click()
  assert.match(await page.getByRole('dialog').getByRole('textbox').inputValue(), /#sample=1\.layers-1$/)
  await page.setViewportSize({ width: 568, height: 320 })
  await page.goto(new URL('view.html#sample=1.layers-1', url).href)
  const presents = shared.locator('.gift')
  await presents.last().waitFor()
  assert.equal(await presents.count(), 3)
  assert.ok(
    await shared
      .locator('main > img')
      .evaluateAll((imgs, srcs) => imgs.every((img, i) => img.src === srcs[i]), sources),
  )
  const names = ['雪人水晶球', '糖霜姜饼人', '驯鹿玩偶', '蝴蝶结拐杖糖', '金星挂饰', '糖果圣诞袜']
  for (const [index, name] of names.entries()) {
    const chosen = presents.nth(index % 3)
    const rect = await chosen.boundingBox()
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 568 && rect.y + rect.height <= 320)
    // Control only the next random draw in this isolated test frame.
    await chosen.evaluate((el, i) => {
      const next = Math.random
      Math.random = () => {
        Math.random = next
        return (i + 0.5) / 6
      }
    }, index)
    await chosen.press(index % 2 ? 'Enter' : 'Space')
    assert.ok(await presents.evaluateAll((bs) => bs.every((b) => b.disabled)))
    await presents.evaluateAll((bs) => bs.forEach((b) => b.click()))
    await page.clock.fastForward(1100)
    const again = shared.locator('#again')
    await again.waitFor()
    assert.equal(await shared.locator('#result strong').innerText(), name)
    const image = shared.locator('#result img')
    assert.ok((await image.getAttribute('src')) === sources[2])
    assert.deepEqual(await image.evaluate((img) => [img.style.left, img.style.top]), [
      -100 * (index % 3) + '%',
      -100 * Math.floor(index / 3) + '%',
    ])
    assert.ok(await again.evaluate((el) => el.matches(':focus')))
    await again.click()
    await shared.locator('.gift:focus').waitFor()
    assert.ok(await chosen.evaluate((el) => el.matches(':focus')))
  }
  await page.reload()
  await shared.locator('#history').click()
  assert.deepEqual(await shared.locator('#list article').allTextContents(), names.toReversed())
  assert.deepEqual(errors, [])
  console.log('PASS · 分层实录与独立作品三图一致，短横屏六件奖品逐一揭晓、锁定、焦点和记录均正确')

  await page.setViewportSize({ width: 1440, height: 860 })
  await page.goto(new URL('?example=layers', url).href)
  await preview.locator('.gift').first().press('Enter')
  await page.clock.fastForward(1200)
  const originalName = await preview.locator('#result strong').innerText()
  await preview.locator('#again').press('Enter')
  await button('查看团队修复版').click()
  await button('查看首次分层生图回放').waitFor()
  await preview.locator('#history').click()
  assert.deepEqual(await preview.locator('#list article').allTextContents(), [originalName])
  await page.keyboard.press('Escape')
  await button('素材').click()
  await prizeButton.click()
  await dialog.getByRole('button', { name: '查看第 6 格' }).click()
  await dialog.getByRole('link', { name: '下载单格' }).waitFor()
  await page.keyboard.press('Escape')
  await button('查看首次分层生图回放').click()
  await button('查看团队修复版').click()
  await button('查看首次分层生图回放').waitFor()
  await button('发布').click()
  await button('立即上线').click()
  assert.match(await page.getByRole('dialog').getByRole('textbox').inputValue(), /#sample=1\.layers-2$/)
  assert.deepEqual(errors, [])
  console.log('PASS · 原录制与修复版可切换，原记录与透明图集继承，修复版单独发布')
} finally {
  mock.closeAllConnections()
  mock.close()
  await browser.close()
}
