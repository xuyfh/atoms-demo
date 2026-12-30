import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = new URL(process.env.APP_URL || 'http://127.0.0.1:4173/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), '工具栏测试仅访问本机')
url.search = '?example=team'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 840 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(8500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', (route) => {
    const request = route.request()
    const { origin, pathname } = new URL(request.url())
    if (origin === url.origin && request.method() === 'GET') {
      if (pathname.endsWith('/api/config')) return route.fulfill({ json: { models: [], codex: false } })
      if (!pathname.includes('/api/')) return route.continue()
    }
    errors.push('意外请求 · ' + pathname)
    return route.abort()
  })
  const bar = page.locator('.workspace .toolbar')
  const menu = bar.locator('.menu-list')
  const button = (name, root = bar) => root.getByRole('button', { name, exact: true })
  const more = button('更多工具')
  const tools = ['计划器', '终端', '执行记录', '笔记本']
  const tab = (name) => bar.locator('.tabs > button').and(button(name))
  async function checkLayout() {
    const clipped = await bar.evaluate((el) => {
      const bounds = el.getBoundingClientRect()
      return Array.from(el.querySelectorAll('button'))
        .filter((button) => {
          const { left, right, width } = button.getBoundingClientRect()
          if (!width) return false
          if (button.closest('.menu-list')) {
            const list = button.closest('.menu-list').getBoundingClientRect()
            return left < Math.max(list.left, 0) || right > Math.min(list.right, innerWidth)
          }
          return left < bounds.left || right > bounds.right
        })
        .map((button) => button.ariaLabel || button.innerText)
    })
    assert.deepEqual(clipped, [], '工具按钮超出容器，屏宽 ' + page.viewportSize().width)
  }

  await page.goto(url.href)
  await more.click()
  const initialMenu = await menu.boundingBox()
  for (const name of tools) {
    assert.equal(await tab(name).count(), 0)
    await button('固定' + name, menu).click()
    await button('取消固定' + name, menu).waitFor()
    assert.equal(await tab(name).getAttribute('aria-pressed'), 'false')
    assert.equal((await menu.boundingBox()).x, initialMenu.x)
    await checkLayout()
  }
  await page.keyboard.press('Escape')
  assert.equal(await more.getAttribute('aria-expanded'), 'false')
  assert.equal(await tab('预览').getAttribute('aria-pressed'), 'true')
  await page.reload()
  for (const name of tools) await tab(name).waitFor()
  await tab('计划器').click()
  await page.locator('.workspace .planner-task').first().waitFor()
  await tab('终端').click()
  await page.getByRole('log', { name: '终端' }).waitFor()
  console.log('PASS · 固定多个工具，不打断预览，刷新后可直达计划器和终端')

  await tab('预览').click()
  for (const width of [1280, 1101, 941, 791, 790, 581, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    if (width === 790) await button('作品', page.locator('.mobile-switch')).click()
    await more.click()
    await checkLayout()
    await page.keyboard.press('Escape')
  }
  await more.click()
  await button('笔记本', menu).click()
  await page.getByLabel('项目笔记').fill('保留这行内容')
  await more.click()
  await button('取消固定笔记本', menu).click()
  await checkLayout()
  await page.keyboard.press('Escape')
  assert.equal(await tab('笔记本').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByLabel('项目笔记').inputValue(), '保留这行内容')
  await tab('预览').click()
  assert.equal(await tab('笔记本').count(), 0)
  await page.setViewportSize({ width: 1440, height: 840 })
  await page.reload()
  await tab('终端').waitFor()
  assert.equal(await tab('笔记本').count(), 0)
  await page.goto(new URL('?example=codex', url).href)
  await more.waitFor()
  assert.equal(await tab('计划器').count(), 0)
  await page.goto(url.href)
  await tab('计划器').waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS · 桌面和窄屏工具不溢出，取消固定后保留当前工具和内容，切换后收起')
} finally {
  await browser.close()
}
