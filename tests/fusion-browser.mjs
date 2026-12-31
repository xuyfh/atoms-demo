import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { chromium } from 'playwright'

// Exercise the static build with the model service disabled and no network access.
const origin = 'https://studio.test'
const dist = new URL('../dist/', import.meta.url)
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}
const files = new Map()
for (const name of await readdir(dist, { recursive: true })) {
  const contentType = types[extname(name)]
  if (contentType) files.set('/' + name, { contentType, body: await readFile(new URL(name, dist)) })
}

const errors = []
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
try {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 820 },
    hasTouch: true,
    offline: true,
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(12000)
  await context.routeWebSocket('**/*', (socket) => socket.close())
  await context.route('**/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'GET' && url.origin === origin) {
      if (url.pathname === '/api/config') return route.fulfill({ json: { models: [], codex: false } })
      const file = files.get(url.pathname === '/' ? '/index.html' : url.pathname)
      if (file) return route.fulfill(file)
    }
    errors.push('意外请求 · ' + request.method() + ' ' + url.pathname)
    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', (err) => errors.push(err.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  async function send(prompt) {
    await page.getByLabel('应用需求').fill(prompt)
    await click('发送需求')
  }
  await page.goto(origin + '/?home')
  await send(
    '请用 React 从零实现一个可玩的 2048 数字合并游戏，4×4 棋盘，方向键和滑动操作，记录分数、最高分，支持撤销和重新开始。',
  )
  const preview = page.frameLocator('.sheet iframe').first()
  const board = preview.locator('#board')
  const cells = (frame) =>
    frame.locator('#board [data-index]').evaluateAll((nodes) => nodes.map((node) => Number(node.dataset.value)))
  const stats = async (frame, score, best, moves) => {
    for (const [id, value] of Object.entries({ score, best, moves })) {
      await frame.locator('#' + id).filter({ hasText: new RegExp('^' + value + '$') }).waitFor()
    }
  }
  await board.waitFor()
  assert.ok(await board.evaluate((node) => Object.keys(node).some((k) => k.startsWith('__reactFiber$'))))
  const initial = await cells(preview)
  assert.equal(initial.length, 16)
  assert.equal(initial.filter(Boolean).length, 2)
  assert.ok(initial.every((value) => [0, 2, 4].includes(value)))
  await stats(preview, 0, 0, 0)
  console.log('PASS · 从空白项目发送统一需求，工作台沙箱渲染 React 棋盘')

  await click('发布')
  await click('立即上线')
  const share = await page.getByLabel('作品链接').inputValue()
  assert.equal(share, origin + '/view.html#sample=1.fusion-A')
  await click('关闭')

  // Restore deterministic positions through the sandbox's own persistence bridge.
  const key = 'forma.fusion.v1'
  const waitForSave = (state) => page.waitForFunction(
    ({ key, state }) => Object.keys(localStorage).some((name) =>
      name.endsWith(':' + key) && localStorage.getItem(name) === JSON.stringify(state),
    ),
    { key, state },
  )
  async function position(frame, values) {
    const cells = values.concat(Array(16 - values.length).fill(0))
    const state = JSON.stringify({ cells, score: 0, best: 0, moves: 0, streak: 0, continued: false })
    await frame.locator('#board').evaluate((_, { key, state }) => localStorage.setItem(key, state), { key, state })
    await waitForSave(state)
    await page.reload()
    await frame.locator('#board').waitFor()
  }
  await position(preview, [2, 2, 2, 2])
  await board.press('ArrowUp')
  await stats(preview, 0, 0, 0)
  await board.press('ArrowLeft')
  await stats(preview, 8, 8, 1)
  const merged = await cells(preview)
  assert.deepEqual(merged.slice(0, 2), [4, 4])
  assert.equal(merged.filter(Boolean).length, 3)
  await waitForSave(await board.evaluate((_, key) => localStorage.getItem(key), key))
  await page.reload()
  await stats(preview, 8, 8, 1)
  assert.deepEqual(await cells(preview), merged)
  await send('改成浅色模式，标题改为「星海合数」')
  await preview.getByRole('heading', { name: '星海合数' }).waitFor()
  await stats(preview, 8, 8, 1)
  assert.deepEqual(await cells(preview), merged)
  await preview.locator('#undo').click()
  await stats(preview, 0, 8, 0)
  assert.deepEqual((await cells(preview)).filter(Boolean), [2, 2, 2, 2])
  await preview.locator('#restart').click()
  await stats(preview, 0, 8, 0)
  assert.equal((await cells(preview)).filter(Boolean).length, 2)
  assert.ok(await preview.locator('#undo').isDisabled())
  console.log('PASS · 方向键、无效步、双合并、刷新与迭代续玩、撤销与重开保留最佳分')

  await position(preview, [1024, 1024])
  await board.press('ArrowLeft')
  await preview.getByRole('dialog').waitFor()
  await stats(preview, 2048, 2048, 1)
  await preview.locator('#continue').click()
  await board.press('ArrowRight')
  await stats(preview, 2048, 2048, 2)
  await position(preview, [2, 2, 8, 16, 8, 16, 32, 64, 16, 32, 64, 8, 32, 64, 8, 16])
  await preview.locator('[data-dir=left]').click()
  await preview.getByRole('dialog', { name: '游戏结束' }).waitFor()
  await stats(preview, 4, 4, 1)
  console.log('PASS · 达到目标后继续、方向按钮和无可用步数时结束')

  await click('导出 HTML')
  const downloaded = page.waitForEvent('download')
  await click('下载 HTML')
  const path = await (await downloaded).path()
  const standalone = 'https://offline.test/game.html'
  await context.route(standalone, (route) => route.fulfill({ path, contentType: types['.html'] }))
  await page.goto(standalone)
  await page.getByRole('heading', { name: '星海合数' }).waitFor()
  await stats(page, 0, 0, 0)
  const start = await cells(page)
  await page.locator('#board').press(start[0] || start[4] || start[8] || start[12] ? 'ArrowRight' : 'ArrowLeft')
  await page.locator('#moves').filter({ hasText: /^1$/ }).waitFor()
  assert.notDeepEqual(await cells(page), start)
  console.log('PASS · 实际下载的 HTML 可独立离线运行，保留标题且不携带玩家存档')

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto(share)
  const viewer = page.frameLocator('iframe')
  const mobile = viewer.locator('#board')
  await stats(viewer, 0, 0, 0)
  await position(viewer, [8, 0, 0, 0, 8])
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const box = await mobile.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 360 && box.y >= 0 && box.y + box.height <= 740)
  const touch = await context.newCDPSession(page)
  for (const [type, offset] of [['touchStart', 0.25], ['touchMove', 0.75], ['touchEnd', null]]) {
    const touchPoints = offset ? [{ x: box.x + box.width / 2, y: box.y + box.height * offset }] : []
    await touch.send('Input.dispatchTouchEvent', { type, touchPoints })
  }
  await stats(viewer, 16, 16, 1)
  assert.equal((await cells(viewer))[12], 16)
  assert.deepEqual(errors, [])
  console.log('PASS · 独立分享页、存档隔离、窄屏布局与真实触摸滑动事件')
} finally {
  await browser.close()
}
