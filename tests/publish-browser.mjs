import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright'

const url = new URL(process.env.APP_URL || 'http://127.0.0.1:4173/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), '发布测试只访问本机工作台')
const publicView = 'https://xuyfh.github.io/atoms-demo/view.html'
const localView = new URL('view.html', url).href
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
try {
  const author = await browser.newContext({ viewport: { width: 1360, height: 820 } })
  const visitor = await browser.newContext({ viewport: { width: 375, height: 780 }, hasTouch: true })
  const errors = []
  for (const context of [author, visitor]) {
    context.setDefaultTimeout(8500)
    context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
    // Never reach a live deployment or start a paid generation.
    await context.route('**/*', (route) => {
      const target = new URL(route.request().url())
      if (target.origin === url.origin && target.pathname.endsWith('/api/config'))
        return route.fulfill({ json: { models: [], codex: false } })
      return target.origin === url.origin && route.request().method() === 'GET'
        ? route.continue()
        : route.abort()
    })
  }
  const page = await author.newPage()
  // Exercise the copy button without changing the user's system clipboard.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(text) {
          window.copied = text
        },
      },
    })
  })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const dialog = (name) => page.getByRole('dialog', { name, exact: true })
  const ready = dialog('你的 app 已准备好上线')
  const published = dialog('作品已上线')
  const link = published.getByLabel('作品链接')
  const preview = page.frameLocator('.sheet iframe').first()
  const title = (frame, name) => frame.getByRole('heading', { name, exact: true }).waitFor()
  async function add(frame, name) {
    await frame.locator('#add').click()
    await frame.locator('[name=name]').fill(name)
    await frame.locator('#save').click()
    await frame.getByText(name, { exact: true }).waitFor()
  }
  async function publish() {
    await click('发布')
    await ready.waitFor()
    assert.ok(await ready.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
    await click('立即上线')
    const href = await link.inputValue()
    assert.ok(href.startsWith(publicView + '#'))
    assert.equal(await published.getByRole('link', { name: '打开作品' }).getAttribute('href'), href)
    await click('复制链接')
    await published.getByText('已复制', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.copied), href)
    await click('关闭')
    return new URL(href).hash
  }
  async function open(context, hash, name) {
    const tab = await context.newPage()
    await tab.goto(localView + hash)
    const frame = tab.frameLocator('iframe[title="分享的作品"]')
    await title(frame, name)
    assert.equal(await tab.getByLabel('应用需求').count(), 0)
    assert.doesNotMatch(await tab.locator('iframe').getAttribute('sandbox'), /allow-same-origin/)
    assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    return { tab, frame }
  }

  await page.goto(url.href)
  await title(preview, '富士山漫游记')
  await click('发布')
  await ready.waitFor()
  await click('稍后')
  await ready.waitFor({ state: 'detached' })
  const first = await publish()
  assert.equal(first, '#sample=1.travel-A')
  await page.reload()
  await click('分享')
  assert.equal(await link.inputValue(), publicView + first)
  await click('关闭')
  await click('对比')
  await click('采用此方案')
  await preview.locator('html.cards').waitFor({ state: 'attached' })
  assert.equal(await publish(), '#sample=1.travel-B')
  console.log('PASS · 稍后、复制、刷新后分享和方案切换')

  const prompt = '换成深色模式，标题改为「湖畔旅行」，EDITOR_ONLY_NOTE'
  await page.getByLabel('应用需求').fill(prompt)
  await click('发送需求')
  await title(preview, '湖畔旅行')
  await add(preview, '仅作者可见')
  await page.setViewportSize({ width: 375, height: 780 })
  const hash = await publish()
  assert.match(hash, /^#app=1\.[A-Za-z0-9_-]+$/)
  const html = gunzipSync(Buffer.from(hash.slice('#app=1.'.length), 'base64url')).toString('utf8')
  assert.match(html, /^<!doctype html>/i)
  assert.doesNotMatch(html, /EDITOR_ONLY_NOTE|仅作者可见|"versions":|"prompt":|forma:sandbox:/)
  assert.ok(
    (await page.locator('.sheet iframe').getAttribute('srcdoc')).endsWith(
      html.replace(/^<!doctype html>\s*/i, ''),
    ),
  )
  const shared = await open(visitor, hash, '湖畔旅行')
  await shared.frame.locator('html.dark.cards').waitFor({ state: 'attached' })
  assert.equal(await shared.frame.getByText('仅作者可见').count(), 0)
  // Existing visitors may still have one JSON snapshot from a previous release.
  const legacy = 'forma:sandbox:shared:' + createHash('sha256').update(html).digest('hex')
  await shared.tab.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify({ keep: '旧', change: '旧', remove: '旧' }))
  }, legacy)
  await shared.tab.reload()
  const readLegacy = () =>
    shared.frame
      .locator('#add')
      .evaluate(() => ['keep', 'change', 'remove'].map((k) => localStorage.getItem(k)))
  assert.deepEqual(await readLegacy(), ['旧', '旧', '旧'])
  await shared.frame.locator('#add').evaluate(() => {
    localStorage.setItem('change', '新')
    localStorage.removeItem('remove')
  })
  await add(shared.frame, '访客添加')
  await shared.tab.reload()
  assert.deepEqual(await readLegacy(), ['旧', '新', null])
  await shared.frame.getByText('访客添加').waitFor()
  const local = await open(author, hash, '湖畔旅行')
  assert.equal(await local.frame.getByText(/仅作者可见|访客添加/).count(), 0)
  await add(local.frame, '同浏览器访客')
  await page.reload()
  await preview.getByText('仅作者可见').waitFor()
  assert.equal(await preview.getByText('同浏览器访客').count(), 0)
  await open(visitor, first, '富士山漫游记')
  console.log('PASS · 窄屏、自包含快照、跨浏览器打开、作者与访客数据隔离、旧链接可用')

  // Dispatch real taps by screen coordinate. Repeated calls to the original
  // disabled button cannot detect an overlapping dialog action.
  const game = () => open(visitor, '#sample=1.layers-2', '圣诞惊喜礼盒')
  const left = await game()
  await left.tab.setViewportSize({ width: 568, height: 320 })
  const history = async ({ frame, tab }, expected) => {
    await frame.locator('#history').press('Enter')
    await frame.locator('#list article').first().waitFor()
    assert.equal(await frame.locator('#list article').count(), expected)
    await tab.keyboard.press('Escape')
    await frame.locator('#history:focus').waitFor()
  }
  for (const [reducedMotion, count] of [
    ['no-preference', 1],
    ['reduce', 2],
  ]) {
    await left.tab.emulateMedia({ reducedMotion })
    // Separate the two independent tap sequences by more than the 340ms guard.
    await left.tab.waitForTimeout(400)
    const gift = left.frame.locator('.gift').nth(1)
    const box = await gift.boundingBox()
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    for (let i = 0; i < 9; i++) {
      await left.tab.touchscreen.tap(x, y)
      await left.tab.waitForTimeout(180)
    }
    const again = left.frame.locator('#again')
    await again.waitFor()
    await left.tab.waitForTimeout(380)
    await again.tap()
    await left.frame.locator('.gift:focus').waitFor()
    await history(left, count)
  }
  console.log('PASS · 短横屏连续触摸在正常和减少动态效果下都只记一次')

  const right = await game()
  await right.tab.emulateMedia({ reducedMotion: 'reduce' })
  const pair = [left, right]
  for (let n = 0; n < 3; n++) {
    await Promise.all(
      pair.map(async ({ frame }, i) => {
        await frame
          .locator('.gift')
          .nth((n + i) % 3)
          .press('Enter')
        const again = frame.locator('#again')
        await again.waitFor()
        await again.press('Space')
        await frame.locator('.gift:focus').waitFor()
      }),
    )
  }
  async function checkStorage(count, entries = []) {
    await Promise.all(
      pair.map(async ({ tab, frame }) => {
        await frame.locator('#history').waitFor()
        const preview = tab.frames().find((frame) => frame.parentFrame() === tab.mainFrame())
        await preview.waitForFunction((n) => localStorage.length === n, count)
        const actual = await preview.evaluate(
          (keys) => keys.map((key) => [key, localStorage.getItem(key)]),
          entries.map(([key]) => key),
        )
        assert.deepEqual(actual, entries)
      }),
    )
  }
  await checkStorage(8)
  await Promise.all(pair.map((tab) => history(tab, 8)))
  await Promise.all(pair.map(({ tab }) => tab.reload()))
  await Promise.all(pair.map((tab) => history(tab, 8)))
  console.log('PASS · 双标签同时抽奖，打开记录和刷新后都保留双方结果')

  // A stale read-modify-write of the entire sandbox can lose an unrelated key.
  const batch = Array.from({ length: 200 }, (_, i) => ['batch:' + i, 'value:' + i])
  await Promise.all(
    pair.map(({ frame }, i) =>
      frame.locator('#history').evaluate(
        (_, entries) => {
          for (const [key, value] of entries) localStorage.setItem(key, value)
        },
        batch.slice(i * 100, (i + 1) * 100),
      ),
    ),
  )
  await checkStorage(208, batch)
  await Promise.all(pair.map(({ tab }) => tab.reload()))
  await checkStorage(208, batch)
  await left.frame.locator('#history').evaluate(() => localStorage.removeItem('batch:0'))
  await checkStorage(207, [['batch:0', null], ...batch.slice(1)])
  await right.frame.locator('#history').evaluate(() => localStorage.clear())
  await checkStorage(0)
  await Promise.all(pair.map(({ tab }) => tab.reload()))
  await checkStorage(0)
  await shared.tab.reload()
  await shared.frame.getByText('访客添加').waitFor()
  console.log('PASS · 双标签并发写入 200 项，刷新后逐键一致，删除和清空仅影响当前作品')

  const { tab: stage, frame: unbox } = await open(visitor, '#sample=1.unbox-1', '圣诞惊喜礼盒')
  const gifts = unbox.locator('.gift')
  const prizes = ['围巾雪人', '圣诞金铃', '姜饼人', '松树水晶球', '小驯鹿', '糖果圣诞袜']
  await unbox.locator('#scene').evaluate((img) => img.decode())
  for (const [i, [width, height]] of [
    [1920, 540],
    [1680, 720],
    [375, 740],
    [320, 568],
    [568, 320],
    [1366, 768],
  ].entries()) {
    await stage.setViewportSize({ width, height })
    const reduced = i === 4
    await stage.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
    await unbox
      .locator('#scene')
      .evaluate((img) => new Promise((resolve) => requestAnimationFrame(() => resolve())))
    const fits = await unbox.locator('#scene').evaluate((img) => {
      const r = img.getBoundingClientRect(),
        ratio = img.naturalWidth / img.naturalHeight
      if (innerWidth / innerHeight < ratio) return getComputedStyle(img).objectFit === 'cover'
      const side = document.querySelector('.far')
      return (
        Math.abs(r.width / r.height - ratio) < 0.002 &&
        Math.abs(r.left * 2 + r.width - innerWidth) < 1 &&
        getComputedStyle(side).display !== 'none' &&
        getComputedStyle(side).objectFit === 'cover'
      )
    })
    assert.ok(fits)
    const pick = gifts.nth(i % 3)
    const pose = await pick.evaluate((button, n) => {
      // Only override the next draw in this isolated test frame.
      const next = Math.random
      Math.random = () => {
        Math.random = next
        return (n + 0.5) / 6
      }
      button.click()
      const lid = button.querySelector('.lid')
      const body = button.querySelector('.box')
      const award = button.querySelector('span.temp:not(.shine)')
      const path = lid.getAnimations()[0].effect.getKeyframes()
      for (const other of document.querySelectorAll('.gift')) other.click()
      return {
        paired:
          lid.style.backgroundImage.includes(document.querySelector('#lids').src) &&
          body.style.backgroundImage.includes(document.querySelector('#boxes').src) &&
          lid.style.backgroundPosition === body.style.backgroundPosition,
        steady: body.getAnimations().length === 0,
        turns: path.some((k) => k.transform?.includes('rotate')),
        locked: document.querySelectorAll('.gift[aria-disabled=true]').length,
        award: award.style.backgroundPosition,
      }
    }, i)
    assert.deepEqual(pose, {
      paired: true,
      steady: true,
      turns: !reduced,
      locked: 3,
      award: (i % 3) * 50 + '% ' + (i > 2 ? 100 : 0) + '%',
    })
    const again = unbox.locator('#again')
    await again.waitFor()
    assert.equal(await unbox.locator('#result strong').innerText(), prizes[i])
    assert.equal(
      await unbox.locator('#result span').evaluate((el) => el.style.backgroundPosition),
      pose.award,
    )
    await again.press('Enter')
    await unbox.locator('.gift:focus:not([aria-disabled])').waitFor()
    assert.ok(
      await pick.evaluate(
        (el) =>
          el.matches(':focus') &&
          !el.querySelector('.temp') &&
          el.querySelector('.lid').getAnimations().length === 0,
      ),
    )
  }
  await stage.reload()
  await unbox.locator('#log').click()
  assert.deepEqual(
    await unbox
      .locator('#result article')
      .evaluateAll((rows) => rows.map((r) => r.childNodes[1].textContent)),
    prizes.toReversed(),
  )
  console.log('PASS · 实录盒身与盒盖独立、六种奖品一致、复位和超宽屏等比显示')

  const { tab: winter, frame: vista } = await open(visitor, '#sample=1.panorama-1', '圣诞惊喜夜')
  const awards = ['雪人水晶球', '圣诞泰迪熊', '糖霜姜饼屋', '圣诞金铃', '金角小驯鹿', '冰晶雪花吊坠']
  await vista.locator('img').evaluateAll((images) => Promise.all(images.map((img) => img.decode())))
  for (const [n, [width, height]] of [
    [1920, 540],
    [1680, 720],
    [3440, 1440],
    [375, 740],
    [320, 568],
    [568, 320],
  ].entries()) {
    await winter.setViewportSize({ width, height })
    await winter.emulateMedia({ reducedMotion: n === 0 ? 'no-preference' : 'reduce' })
    const fills = await vista.locator('#bg').evaluate((image) => {
      const style = getComputedStyle(image)
      const bounds = image.getBoundingClientRect()
      return (
        Math.abs(image.naturalWidth / image.naturalHeight - 32 / 9) < 0.01 &&
        style.objectFit === 'cover' &&
        style.objectPosition === '50% 50%' &&
        style.filter === 'none' &&
        bounds.width === innerWidth &&
        bounds.height === innerHeight &&
        document.querySelectorAll('img:not([hidden])').length === 1 &&
        [...document.querySelectorAll('.gift')].every((gift) => {
          const r = gift.getBoundingClientRect()
          return (
            r.left >= 0 &&
            r.right <= innerWidth &&
            r.bottom <= innerHeight &&
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === gift
          )
        })
      )
    })
    assert.ok(fills, 'unblurred panorama and reachable gifts at ' + width)
    const pick = vista.locator('.gift').nth(n % 3)
    const match = await pick.evaluate((button, i) => {
      const next = Math.random
      Math.random = () => {
        Math.random = next
        return (i + 0.5) / 6
      }
      button.click()
      for (const g of document.querySelectorAll('.gift')) g.click()
      const sheet = document.querySelector('#prizes'),
        side = sheet.naturalWidth / 3
      const tile = document.createElement('canvas')
      tile.width = tile.height = side
      tile
        .getContext('2d')
        .drawImage(sheet, (i % 3) * side, Math.floor(i / 3) * side, side, side, 0, 0, side, side)
      return (
        document.querySelectorAll('.fly').length === 1 &&
        button.querySelector('.fly').toDataURL() === tile.toDataURL() &&
        (i > 0 ||
          (button.querySelector('.lid').getAnimations().length === 1 &&
            !button.querySelector('.box').getAnimations().length))
      )
    }, n)
    assert.ok(match)
    await vista.locator('#pop[open] #done').waitFor()
    assert.equal(await vista.locator('#list').textContent(), awards[n])
    await vista.locator('#done').press('Enter')
    await vista.locator('.gift:focus').waitFor()
    assert.ok(await pick.evaluate((b) => b.matches(':focus') && !b.querySelector('.fly,i')))
  }
  await winter.reload()
  await vista.locator('#history').press('Enter')
  assert.deepEqual(
    await vista.locator('#list div').evaluateAll((rows) => rows.map((row) => row.childNodes[1].textContent)),
    awards.toReversed(),
  )
  console.log('PASS · 全景原始交付在六种视口等比居中，奖品图像、名称与存档一致')

  const { tab: hd, frame: scene } = await open(visitor, '#sample=1.panorama-hd-1', '圣诞奇遇夜')
  const size = await scene.locator('#scene').evaluate(async (image) => {
    await image.decode()
    return [image.naturalWidth, image.naturalHeight, image.src.startsWith('data:image/png;base64,')]
  })
  assert.deepEqual(size, [3040, 855, true])
  const hdPrizes = ['围巾小熊', '雪人水晶球', '驯鹿金铃', '糖霜姜饼屋', '圣诞小火车', '星帽小企鹅']
  const checkBounds = () =>
    scene.locator('main').evaluate((main) => {
      const root = document.documentElement
      return (
        root.scrollWidth === root.clientWidth &&
        root.clientWidth === innerWidth &&
        [...main.querySelectorAll('#row button')].every((g) => {
          const rect = g.getBoundingClientRect(),
            shadow = getComputedStyle(g, '::before')
          return (
            rect.left >= 0 &&
            rect.right <= innerWidth &&
            rect.top >= 0 &&
            rect.bottom <= innerHeight &&
            parseFloat(shadow.left) >= 0 &&
            parseFloat(shadow.right) >= 0
          )
        })
      )
    })
  for (const [index, [width, height]] of [
    [320, 568],
    [375, 740],
    [390, 844],
    [568, 320],
    [1920, 540],
    [3440, 1440],
  ].entries()) {
    await hd.setViewportSize({ width, height })
    await scene
      .locator('main')
      .evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())))
    assert.ok(await checkBounds())
    const gift = scene.locator('#row button').nth(index % 3)
    const tile = await gift.evaluate((button, i) => {
      const original = Math.random
      Math.random = () => {
        Math.random = original
        return (i + 0.5) / 6
      }
      button.click()
      return button.querySelector('.loot').style.backgroundPosition
    }, index)
    assert.equal(tile, (index % 3) * 50 + '% ' + Math.floor(index / 3) * 100 + '%')
    await scene.locator('.pick .spark').first().waitFor({ state: 'attached' })
    assert.equal(await scene.locator('#row button:disabled').count(), 3)
    assert.ok(await checkBounds())
    await scene.locator('#again').waitFor()
    assert.equal(await scene.locator('#win h2').textContent(), hdPrizes[index])
    assert.equal(await scene.locator('#win span').evaluate((s) => s.style.backgroundPosition), tile)
    await scene.locator('#again').press('Enter')
    await scene.locator('#row button:enabled:focus').waitFor()
    assert.ok(await checkBounds())
  }
  await hd.reload()
  await scene.locator('#log').press('Enter')
  assert.deepEqual(
    await scene.locator('#list div').evaluateAll((rows) => rows.map((r) => r.childNodes[1].textContent)),
    hdPrizes.toReversed(),
  )
  console.log('PASS · 高清 PNG 原尺寸、手机礼盒阴影和开盖边界、六种奖品与刷新记录')

  const bad = await visitor.newPage()
  await bad.goto(localView + '#app=1.broken')
  await bad.getByRole('alert').getByText('无法打开作品').waitFor()
  assert.equal(await bad.locator('iframe').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS · 损坏链接不挂载作品')
} finally {
  await browser.close()
}
