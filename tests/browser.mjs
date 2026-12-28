import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const url = process.env.APP_URL || 'http://127.0.0.1:4173/'
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
try {
  const context = await browser.newContext({ viewport: { width: 1360, height: 820 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8500)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const send = async (text) => {
    await page.getByLabel('应用需求').fill(text)
    await click('发送需求')
  }
  const frame = page.frameLocator('.sheet iframe').first()
  await page.goto(url, { timeout: 45000 })
  await frame.getByText('富士山漫游记').waitFor()
  await frame.locator('#add').click()
  await frame.locator('[name=name]').fill('看日落 <Lake>')
  await frame.locator('#save').click()
  const place = frame.getByText('看日落 <Lake>', { exact: true })
  await place.waitFor()
  await page.reload()
  await place.waitFor()
  await click('对比')
  assert.equal(await page.locator('.sheet iframe').count(), 2)
  assert.equal(await page.frameLocator('.sheet iframe').last().getByText('看日落 <Lake>').count(), 0)
  await click('当前方案')
  await send('换成深色模式，标题改为「湖畔旅行」')
  await frame.locator('html.dark').waitFor({ state: 'attached' })
  await frame.getByRole('heading', { name: '湖畔旅行' }).waitFor()
  await place.waitFor()
  await click('版本历史')
  await page.locator('.version').filter({ hasText: 'v1 ' }).last().click()
  await frame.getByText('富士山漫游记').waitFor()
  await place.waitFor()
  await click('手机预览')
  assert.ok((await page.locator('.sheet iframe').boundingBox()).width <= 390)
  await click('桌面预览')
  await click('代码')
  assert.match(await page.locator('pre').innerText(), /localStorage/)
  await click('预览')
  console.log('PASS · 沙箱写入、刷新、方案隔离、样式迭代、回滚与源码')
  await click('新建项目')
  await click('双方案')
  await send('做一个项目看板，任务：排期、设计、上线')
  await frame.getByText('排期', { exact: true }).waitFor()
  await click('采用此方案')
  await page.locator('.comparing').waitFor({ state: 'detached' })
  await frame.locator('html.B').waitFor({ state: 'attached' })
  // The chosen frame replaces both comparison frames. Wait for a paint in the new browsing context.
  await frame
    .locator('body')
    .evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
  await frame.getByText('新建任务', { exact: true }).click()
  await frame.locator('input[name=title]').fill('集成验收')
  await frame.locator('#submit').click()
  await frame.getByText('集成验收', { exact: true }).waitFor()
  await page.reload()
  await frame.getByText('集成验收', { exact: true }).waitFor()
  await click('导出 HTML')
  const waiting = page.waitForEvent('download')
  await click('下载 HTML')
  const download = await waiting
  const html = await readFile(await download.path(), 'utf8')
  assert.match(html, /<!doctype html>/i)
  assert.ok(!html.includes('集成验收') && !html.includes('postMessage('))
  const offline = await browser.newPage()
  await offline.context().setOffline(true)
  const file = await import('node:os').then((os) => os.tmpdir() + '/forma-' + crypto.randomUUID() + '.html')
  await download.saveAs(file)
  try {
    await offline.goto(pathToFileURL(file).href)
    await offline.getByText('上线', { exact: true }).waitFor({ timeout: 5000 })
    await offline.getByText('新建任务', { exact: true }).click()
    await offline.locator('input[name=title]').fill('离线编辑')
    await offline.locator('#submit').click()
    await offline.reload()
    await offline.getByText('离线编辑', { exact: true }).waitFor({ timeout: 5000 })
  } finally {
    await offline.close()
    await import('node:fs/promises').then((fs) => fs.unlink(file))
  }
  console.log('PASS · 双方案选择、真实任务数据、单文件离线运行')
  for (const [label, selector] of [
    ['日常记账', '#category'],
    ['专注计时', '#time'],
    ['习惯打卡', '.today'],
  ]) {
    await click('新建项目')
    await click(label)
    await click('发送需求')
    await frame.locator(selector).first().waitFor()
  }
  await click('我的项目')
  await page.locator('.project-main').filter({ hasText: '富士山漫游记' }).click()
  await place.waitFor()
  await page.setViewportSize({ width: 375, height: 780 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375)
  await click('对话')
  await click('新建项目')
  await send('帮我定制一组彩虹渐变')
  await page.getByRole('alert').waitFor()
  await send('生成一个专注 40 分钟，休息 8 分钟的计时器')
  await frame.getByText('40:00').waitFor()
  await frame.getByText('开始专注').click()
  await frame.getByText('暂停').waitFor()
  console.log('PASS · 五种本地应用、项目切换、未支持需求反馈、移动端')
  await page.setViewportSize({ width: 1360, height: 820 })
  const requests = []
  let breakLayout = false
  // No real credentials or provider traffic. Check direct mode and its sandbox via a local response.
  await page.route('https://api.deepseek.com/**', async (route) => {
    const data = route.request().postDataJSON()
    requests.push(data)
    const content =
      breakLayout && !data.messages.at(-1).content.includes('浏览器试运行发现的问题')
        ? '<!doctype html><html><body><button style="width:850px">太宽</button><script>localStorage.setItem("test-only","1")</script></body></html>'
        : '<!doctype html><html><head><title>测试</title></head><body><button>计数</button><script>const b=document.querySelector("button");b.onclick=()=>{b.textContent="完成";localStorage.setItem("counter","1")};if(localStorage.getItem("counter"))b.textContent="完成"</script></body></html>'
    await route.fulfill({ json: { choices: [{ message: { content } }] } })
  })
  await click('模型设置')
  await page.getByText('连接大模型', { exact: true }).click()
  await page.locator('input[type=password]').fill('browser-test-only')
  await page.getByLabel('模型 B（可选）').fill('model-b')
  await click('应用设置')
  await click('双方案')
  await send('改成一个点击计数器')
  await frame.getByText('计数').click()
  await frame.getByText('完成').waitFor()
  assert.equal(requests.length, 2)
  assert.ok(requests.some((x) => x.model === 'model-b'))
  assert.ok(requests.every((x) => x.messages.at(-1).content.includes('专注时光')))
  await click('模型设置')
  await page.getByRole('checkbox').check()
  await click('应用设置')
  await click('双方案')
  breakLayout = true
  await send('修复窄屏显示')
  await page.getByText(/已在桌面和手机宽度试运行.*已修复/).waitFor()
  assert.equal(requests.length, 4)
  assert.ok(requests[3].messages.at(-1).content.includes('375px 宽度下有横向溢出'))
  assert.ok(!requests[3].messages.at(-1).content.includes('960px 宽度下有横向溢出'))
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('test-only')), false)
  await page.reload()
  await frame.getByText('完成').waitFor()
  assert.equal(await page.getByLabel('选择模型').innerText(), '本地引擎')
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('browser-test-only')), false)
  assert.deepEqual(errors, [])
  console.log('PASS · 模拟双模型请求、旧版源码上下文、窄屏诊断与单次修复、密钥不落盘')
} finally {
  await browser.close()
}
