import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { chromium } from 'playwright'

// Serve the same build in both secure contexts, without a server or a real upload.
// Snapshot the files before launching Chrome so a rebuild cannot mix asset versions.
const dist = new URL('../dist/', import.meta.url)
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
}
const files = new Map()
for (const name of await readdir(dist, { recursive: true })) {
  const contentType = types[extname(name)]
  if (contentType) files.set(name, { contentType, body: await readFile(new URL(name, dist)) })
}
const studio = 'https://xuyfh.github.io/atoms-demo/'
const local = 'http://127.0.0.1:4173/'
const receipt = { commit: 'a'.repeat(40), id: 'f'.repeat(32) }
const raw =
  'https://raw.githubusercontent.com/xuyfh/atoms-demo/' + receipt.commit + '/objects/' + receipt.id + '.bin'
const errors = []
const requests = []
let approved = false
let uploads = 0
let downloads = 0
let packet
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
async function isolatedPage(visitor = false) {
  const context = await browser.newContext({ serviceWorkers: 'block', offline: true })
  context.setDefaultTimeout(12000)
  context.on('page', (page) => page.on('pageerror', (err) => errors.push(err.message)))
  await context.routeWebSocket('**/*', (socket) => socket.close())
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = request.url()
    const method = request.method()
    const headers = request.headers()
    requests.push(url, JSON.stringify(headers))
    if (method === 'GET') {
      if (!visitor && url === local + 'api/config')
        return route.fulfill({ json: { codex: true, team: true, models: [] } })
      if (visitor && url === raw && packet && !headers.referer) {
        downloads++
        return route.fulfill({
          contentType: 'application/octet-stream',
          headers: { 'access-control-allow-origin': new URL(studio).origin },
          body: packet,
        })
      }
      const base = [studio, ...(!visitor ? [local] : [])].find((base) => url.startsWith(base))
      if (base) {
        const path = url.slice(base.length).split('?')[0] || 'index.html'
        if (files.has(path)) return route.fulfill(files.get(path))
      }
    }
    if (!visitor && method === 'POST' && url === local + 'api/share') {
      uploads++
      if (
        approved &&
        headers.origin === new URL(local).origin &&
        !headers.referer &&
        headers['content-type'] === 'application/octet-stream'
      ) {
        packet = request.postDataBuffer()
        return route.fulfill({ json: receipt })
      }
    }
    errors.push('意外请求 · ' + method + ' ' + new URL(url).pathname)
    return route.abort()
  })
  return context.newPage()
}
const button = (root, name) => root.getByRole('button', { name, exact: true })

try {
  const author = await isolatedPage()
  await author.goto(studio + '?local=1')
  // The incompressible inline asset would exceed the browser's URL length limit.
  const asset = randomBytes(1600000).toString('base64')
  const title = '大作品测试 · 独立访客'
  const html =
    '<!doctype html><html><body><h1>' +
    title +
    '</h1>' +
    '<script id="asset" type="application/octet-stream">' +
    asset +
    '</script>' +
    '<button onclick="this.textContent=\'已打开\'">打开礼盒</button></body></html>'
  await button(author, '代码').click()
  await button(author, '编辑代码').click()
  await author.getByLabel('HTML 源码').fill(html)
  await button(author, '保存版本').click()
  await author.frameLocator('.sheet iframe').getByRole('heading', { name: title }).waitFor()
  await button(author, '发布').click()
  await button(author, '立即上线').click()
  const proceed = button(author, '前往本机确认')
  await proceed.waitFor()
  assert.equal(uploads, 0)

  async function confirmation() {
    const [popup] = await Promise.all([author.waitForEvent('popup'), proceed.click()])
    await button(popup, '确认上传').waitFor()
    assert.equal(popup.url(), local + '?share-receiver=1')
    assert.ok(await popup.evaluate(() => window.opener === null))
    assert.equal(uploads, 0)
    return popup
  }
  const first = await confirmation()
  await Promise.all([first.waitForEvent('close'), button(first, '取消').click()])
  await author.getByRole('alert').filter({ hasText: '已取消发布' }).waitFor()
  assert.equal(uploads, 0)
  console.log('PASS · 加密大作品经本机确认页桥接，取消后无上传')

  const retry = await confirmation()
  approved = true
  await Promise.all([retry.waitForEvent('close'), button(retry, '确认上传').click()])
  const link = await author.getByLabel('作品链接').inputValue()
  assert.equal(uploads, 1)
  assert.ok(packet.length > 1572864)
  assert.ok(!packet.includes(title) && !packet.includes(asset.slice(0, 64)))
  const prefix = studio + 'view.html#cloud=1.' + receipt.commit + '.' + receipt.id + '.'
  assert.ok(link.startsWith(prefix))
  const key = link.slice(prefix.length)
  assert.match(key, /^[\w-]{43}$/)
  assert.ok(!packet.includes(Buffer.from(key, 'base64url')))
  console.log('PASS · 重新发起并确认后仅上传一次密文，生成包含版本和作品编号的短链接')

  const visitor = await isolatedPage(true)
  await visitor.goto(link)
  const frame = visitor.frameLocator('iframe')
  await frame.getByRole('heading', { name: title }).waitFor()
  assert.ok((await frame.locator('#asset').textContent()) === asset)
  await button(frame, '打开礼盒').click()
  await button(frame, '已打开').waitFor()
  assert.equal(downloads, 1)
  assert.equal(uploads, 1)
  assert.ok(requests.every((text) => !text.includes(key)))
  assert.deepEqual(errors, [])
  console.log('PASS · 新访客仅凭链接读取模拟 GitHub 文件，解密后素材完整、可交互，密钥未随请求发送')
} finally {
  await browser.close()
}
