import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'

const url = new URL(process.env.APP_URL || 'http://127.0.0.1:4173/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
const background = await readFile(new URL('../src/examples/winter-fast-background.png', import.meta.url))
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const errors = []
async function fresh() {
  const page = await browser.newPage({ viewport: { width: 1360, height: 810 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/^https?:/, (r) => {
    const req = r.request()
    const target = new URL(req.url())
    if (req.method() !== 'GET' || target.origin !== url.origin) {
      errors.push('unexpected ' + req.method() + ' ' + target.pathname)
      return r.abort()
    }
    if (target.pathname.endsWith('/api/config')) return r.fulfill({ json: { models: [], codex: false } })
    return r.continue()
  })
  return page
}
try {
  const page = await fresh()
  const frame = page.frameLocator('iframe')
  const gate = Promise.withResolvers()
  let requests = 0
  await page.route(/winter-fast-background.*\.png/, async (r) => {
    requests++
    if (requests === 1) {
      await gate.promise
      const damaged = Buffer.from(background)
      damaged[damaged.length - 1] ^= 1
      return r.fulfill({ body: damaged, contentType: 'image/png' })
    }
    return r.continue()
  })
  const sample = 'view.html#sample=1.winter-fast-1'
  await page.goto(new URL(sample, url).href)
  const scene = frame.locator('.scene')
  assert.equal(
    await scene.evaluate(async (i) => {
      await i.decode()
      return i.naturalWidth
    }),
    1024,
  )
  await frame.locator('.gift').last().click()
  await frame.locator('.chosen .star').first().waitFor()
  assert.equal(await frame.locator('.gift:disabled').count(), 3)
  const prize = await frame.locator('#content strong').innerText()
  gate.resolve()
  await page.getByRole('button', { name: '重新加载高清图' }).click()
  const png = await frame.locator('img[src^="blob:"]').evaluate(async (i) => {
    await i.decode()
    return [i.naturalWidth, i.naturalHeight]
  })
  assert.deepEqual(png, [3040, 855])
  assert.equal(await frame.locator('#content strong').innerText(), prize)
  await frame.locator('#again').press('Enter')
  await frame.locator('.gift:enabled:focus').waitFor()
  assert.equal(requests, 2)
  await page.reload()
  await frame.locator('#history').press('Enter')
  assert.equal(await frame.locator('#content article').count(), 1)
  assert.ok((await frame.locator('#content article').innerText()).includes(prize))
  await page.close()
  console.log('PASS · 高清图前即可开盖，损坏重试保留中奖弹窗与记录')
  const editor = await fresh()
  const click = (name) => editor.getByRole('button', { name, exact: true }).click()
  // An editor never saves or exports the temporary poster as the real file.
  const waiting = Promise.withResolvers()
  await editor.route(
    /winter-fast-background.*\.png/,
    async (route) => {
      await waiting.promise
      return route.fulfill({ status: 503 })
    },
    { times: 1 },
  )
  await editor.goto(new URL('?example=winter-fast', url).href)
  await editor.getByRole('progressbar', { name: '高清原图下载' }).waitFor()
  assert.equal(await editor.getByRole('link', { name: /先试玩/ }).getAttribute('href'), './' + sample)
  waiting.resolve()
  await editor.getByText('高清原图未能载入').waitFor()
  await click('重新加载')
  const work = editor.frameLocator('.sheet iframe')
  await work.locator('.gift').last().waitFor()
  await click('概览')
  await click('编辑应用信息')
  await editor.getByLabel('应用名称', { exact: true }).fill('雪夜试映')
  await editor.getByLabel('应用简介', { exact: true }).fill('仅作者能看到的简介')
  await click('保存信息')
  await editor.getByText('仅作者能看到的简介', { exact: true }).waitFor()
  await editor.getByText('已保存至本机', { exact: true }).waitFor()
  await editor.reload()
  await editor.locator('.project-toggle').getByText('雪夜试映').waitFor()
  await click('概览')
  await editor.getByText('仅作者能看到的简介', { exact: true }).waitFor()
  await click('预览')
  await click('发布')
  await click('立即上线')
  const link = editor.getByLabel('作品链接')
  assert.equal(new URL(await link.inputValue()).hash, '#sample=1.winter-fast-1')
  await click('导出作品')
  await editor.getByRole('dialog', { name: '导出独立网页' }).waitFor()
  await click('关闭')
  console.log('PASS · 编辑项目资料、刷新保存和原始示例发布')
  await click('修改文本')
  await work.locator('h1').click()
  const dialog = editor.getByRole('dialog', { name: '修改文本' })
  await dialog.getByRole('textbox').fill('测试标题 {{image-1}}')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await work.getByText('测试标题 {{image-1}}', { exact: true }).waitFor()
  await click('导出 HTML')
  const downloaded = editor.waitForEvent('download')
  await click('下载 HTML')
  const html = await readFile(await (await downloaded).path(), 'utf8')
  assert.ok(html.length > 7500000)
  assert.ok(!html.includes('仅作者能看到的简介'))
  await click('发布')
  await click('立即上线')
  const href = await link.inputValue()
  assert.ok(href.length < 16000)
  const hash = new URL(href).hash
  assert.ok(hash.startsWith('#scene=1.'))
  const visitor = await fresh()
  await visitor.goto(new URL('view.html' + hash, url).href)
  const visitorFrame = visitor.frameLocator('iframe')
  await visitorFrame.getByText('测试标题 {{image-1}}', { exact: true }).waitFor()
  const source = await visitor.locator('iframe').getAttribute('srcdoc')
  assert.ok(source.endsWith(html.replace(/^\s*<!doctype[^>]*>/i, '')))
  assert.equal(
    sha(Buffer.from((await visitorFrame.locator('.scene').getAttribute('src')).split(',')[1], 'base64')),
    sha(background),
  )
  console.log(
    'PASS · 自定义原图网页 ' +
      Buffer.byteLength(html) +
      ' 字节，链接 ' +
      href.length +
      ' 字符，独立访客还原一致，无上传',
  )
  const fingerprint = sha('data:image/png;base64,' + background.toString('base64'))
  for (const parts of [
    ['', 'unknown', ''],
    ['', fingerprint, '', fingerprint, '', fingerprint, ''],
  ]) {
    const malformed = gzipSync(JSON.stringify(parts)).toString('base64url')
    await visitor.goto(new URL('view.html#scene=1.' + malformed, url).href)
    await visitor.getByRole('heading', { name: '无法打开作品' }).waitFor()
    assert.equal(await visitor.locator('iframe').count(), 0)
  }
  assert.deepEqual(errors, [])
  console.log('PASS · 拒绝未知素材和超限展开')
} finally {
  await browser.close()
}
