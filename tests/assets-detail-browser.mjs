import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { chromium } from 'playwright'

const url = new URL(process.env.APP_URL || 'http://127.0.0.1:4173/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), '素材测试仅访问本机')
const originals = new Map()
for (const [name, file] of [
  ['场景背景.png', 'background.png'],
  ['礼盒盒身.webp', 'boxes.webp'],
  ['独立盒盖.webp', 'lids.webp'],
  ['奖品图集.webp', 'prizes.webp'],
]) {
  originals.set(name, await readFile(new URL('../src/examples/panorama-hd-' + file, import.meta.url)))
}

function checkArchive(zip) {
  const end = zip.length - 22
  assert.equal(zip.readUInt32LE(end), 0x06054b50)
  assert.equal(zip.readUInt16LE(end + 10), originals.size)
  let cursor = zip.readUInt32LE(end + 16)
  assert.equal(cursor + zip.readUInt32LE(end + 12), end)
  const found = new Set()
  for (let i = 0; i < originals.size; i++) {
    assert.equal(zip.readUInt32LE(cursor), 0x02014b50)
    const local = zip.readUInt32LE(cursor + 42)
    assert.equal(zip.readUInt32LE(local), 0x04034b50)
    assert.equal(zip.readUInt16LE(local + 6), 0x800)
    assert.equal(zip.readUInt16LE(local + 8), 0)
    const length = zip.readUInt16LE(cursor + 28)
    const path = zip.toString('utf8', cursor + 46, cursor + 46 + length)
    assert.match(path, /^\d+-[^/\\]+$/)
    const name = path.replace(/^\d+-/, '')
    assert.equal(zip.toString('utf8', local + 30, local + 30 + length), path)
    const start = local + 30 + length
    const file = zip.subarray(start, start + zip.readUInt32LE(cursor + 24))
    assert.equal(crc32(file), zip.readUInt32LE(cursor + 16))
    assert.ok(file.equals(originals.get(name)), name)
    found.add(name)
    cursor += 46 + length
  }
  assert.equal(cursor, end)
  assert.equal(found.size, originals.size)
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
try {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 820 },
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(12000)
  const errors = []
  await context.route('**/*', (route) => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin === url.origin && route.request().method() === 'GET') {
      if (pathname.endsWith('/api/config')) return route.fulfill({ json: { models: [], codex: false } })
      if (!pathname.includes('/api/')) return route.continue()
    }
    errors.push(origin + pathname)
    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  const assets = page.locator('.studio-assets')
  const button = (name) => assets.getByRole('button', { name, exact: true })
  const download = async (label, name) => {
    const [file] = await Promise.all([page.waitForEvent('download'), button(label).click()])
    assert.equal(file.suggestedFilename(), name)
    return readFile(await file.path())
  }
  await page.goto(new URL('?example=panorama-hd', url).href)
  await page.getByRole('button', { name: '素材', exact: true }).click()
  await button('查看素材 · 场景背景').locator('img').click()
  const viewer = assets.getByRole('region', { name: '素材详情' })
  const metadata = viewer.locator('.asset-metadata')
  await metadata.getByText(/3040 × 855 px · .* MiB/).waitFor()
  assert.match(await metadata.innerText(), /场景背景\.png/)
  const width = () => viewer.locator('img').evaluate((el) => el.clientWidth)
  const before = await width()
  assert.ok(before > 250)
  await button('放大').click()
  assert.ok((await width()) > before)
  await page.keyboard.press('-')
  assert.equal(await width(), before)
  await button('下一个').click()
  await metadata.getByText('礼盒盒身.webp').waitFor()
  await page.keyboard.press('ArrowRight')
  await metadata.getByText('独立盒盖.webp').waitFor()
  assert.ok((await download('下载当前素材', '独立盒盖.webp')).equals(originals.get('独立盒盖.webp')))
  await page.keyboard.press('ArrowLeft')
  await button('上一个').click()
  await metadata.getByText('场景背景.png').waitFor()
  assert.ok((await download('下载当前素材', '场景背景.png')).equals(originals.get('场景背景.png')))
  const chip = page.locator('.target-chip')
  await button('添加到聊天').click()
  await chip.getByText('素材 · 场景背景').waitFor()
  assert.equal(await chip.getAttribute('title'), '#scene')
  await page.getByRole('button', { name: '移除元素', exact: true }).click()
  await button('返回').click()
  await button('列表视图').click()
  await assets.getByLabel('搜索素材').fill('盒盖')
  await button('查看素材 · 独立盒盖').click()
  assert.ok(await button('下一个').isDisabled())
  await page.keyboard.press('Escape')
  assert.ok(await button('查看素材 · 独立盒盖').evaluate((el) => document.activeElement === el))
  assert.equal(await assets.getByLabel('搜索素材').inputValue(), '盒盖')
  assert.equal(await assets.locator('.asset-list .asset-card').count(), 1)
  await button('添加到聊天').click()
  await chip.getByText('素材 · 独立盒盖').waitFor()
  assert.equal(await chip.getAttribute('title'), '#lid')
  await page.getByRole('button', { name: '移除元素', exact: true }).click()
  checkArchive(await download('下载所有素材', '全部素材.zip'))
  await button('全部').click()
  await page.setViewportSize({ width: 320, height: 568 })
  await page.getByRole('button', { name: '作品', exact: true }).click()
  await button('查看素材 · 场景背景').click()
  await metadata.getByText(/3040 × 855 px/).waitFor()
  assert.ok(await assets.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await button('返回').click()
  assert.ok(await assets.evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.deepEqual(errors, [])
  console.log(
    'PASS · 素材详情、缩放与键盘、添加到聊天、筛选与返回、原图下载、ZIP 四张原图逐字节核对和窄屏布局',
  )
} finally {
  await browser.close()
}
