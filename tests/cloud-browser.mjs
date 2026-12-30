// Build first. Run against a disposable production server, never an existing
// workspace or a configured remote service.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const host = '127.0.0.1'
const root = fileURLToPath(new URL('../', import.meta.url))
await access(join(root, 'dist/index.html'))
const probe = createServer().listen(0, host)
await once(probe, 'listening')
const { port } = probe.address()
await new Promise((resolve) => probe.close(resolve))
const origin = 'http://' + host + ':' + port
const team = origin + '/?team=1'
const directory = await mkdtemp(join(tmpdir(), 'forma-cloud-browser-'))
const service = spawn(process.execPath, ['server/index.mjs', '--cloud'], {
  cwd: root,
  env: { HOST: host, PORT: String(port), FORMA_DB: join(directory, 'test.sqlite') },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const stopped = once(service, 'exit')
let browser
try {
  const [ready] = await Promise.race([
    once(service.stdout, 'data', { signal: AbortSignal.timeout(10000) }),
    stopped.then(([code]) => {
      throw Error('协作测试服务异常退出 ' + code)
    }),
  ])
  assert.ok(ready.toString().includes(origin))
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
  const errors = []
  async function open() {
    const context = await browser.newContext({
      serviceWorkers: 'block',
      viewport: { width: 1360, height: 840 },
    })
    context.setDefaultTimeout(10000)
    context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
    await context.route('**/*', (route) => {
      const target = new URL(route.request().url())
      if (target.origin === origin) return route.continue()
      errors.push('意外请求 · ' + target.origin + target.pathname)
      return route.abort()
    })
    return context.newPage()
  }
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  const click = (page, name) => button(page, name).click()
  const field = (page, name) => page.getByLabel(name, { exact: true })
  const source = (page) => field(page, '协作源码')
  const waitSource = (page, text) => source(page).filter({ hasText: text }).waitFor()
  async function submit(page, buttonName, path) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (res) => res.url() === origin + '/api/cloud' + path && res.request().method() === 'POST',
      ),
      click(page, buttonName),
    ])
    assert.equal(response.status(), 200, buttonName)
    return response.json()
  }
  async function register(name) {
    const page = await open()
    await page.goto(team)
    await click(page, '注册账号')
    await field(page, '用户名').fill(name)
    await field(page, '密码').fill(randomUUID())
    await submit(page, '注册并登录', '/register')
    return page
  }

  const owner = await register('冬日工作室')
  const editor = await register('协作同学')
  await editor.setViewportSize({ width: 390, height: 780 })
  await field(owner, '项目名称').fill('协作验收')
  await field(owner, '从其他工作台导入 HTML').setInputFiles({
    name: 'studio.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<h1>来自本机的作品</h1>'),
  })
  const { project } = await submit(owner, '创建协作项目', '/projects')
  const projectPath = '/projects/' + project.id
  const endpoint = origin + '/api/cloud' + projectPath
  await owner.frameLocator('iframe').getByText('来自本机的作品').waitFor()
  await click(owner, '邀请协作者')
  await field(owner, '邀请权限').selectOption('editor')
  await click(owner, '生成邀请链接')
  const invitation = await field(owner, '邀请链接').inputValue()
  assert.equal(new URL(invitation).origin, origin)
  await editor.goto('about:blank')
  await editor.goto(invitation)
  await submit(editor, '接受邀请', '/join')
  await owner.getByText('2 人在线', { exact: true }).waitFor()
  await field(owner, '邀请链接').waitFor({ state: 'detached' })
  console.log('PASS · 两个独立账号、单次邀请、在线状态')

  await click(owner, '代码')
  await click(editor, '代码')
  await source(owner).focus()
  await source(owner).press('ControlOrMeta+a')
  const html =
    '<!doctype html><html><body><h1>共同编辑</h1><p id="prize"></p>' +
    '<script>document.querySelector("#prize").textContent=window.formaData?.rows[0]?.prize??"未绑定"</script></body></html>'
  await owner.keyboard.insertText(html)
  await waitSource(editor, '共同编辑')
  await source(editor).focus()
  await source(editor).press('End')
  const note = '<!-- 成员修改 -->'
  await editor.keyboard.insertText(note)
  await waitSource(owner, '成员修改')
  const saved = await submit(editor, '保存版本', projectPath + '/live/save')
  assert.equal(saved.version, project.version + 1)
  const draft = await (await owner.request.get(endpoint + '/live')).json()
  assert.equal(draft.html, html + note)
  assert.equal(draft.clock, draft.savedClock)
  console.log('PASS · 双向同步、保存与快照内容')

  await click(owner, '数据库')
  await click(editor, '数据库')
  await click(owner, '新建集合')
  await field(owner, '集合名称').fill('奖品')
  await click(owner, '创建集合')
  await click(editor, '添加记录')
  await field(editor, '记录内容').fill('{"prize":"私有奖品"}')
  await click(editor, '保存记录')
  await owner.getByText(/私有奖品/).waitFor()
  await click(owner, '绑定到预览')
  await click(owner, '允许读取并预览')
  async function prize(page, text) {
    const result = page.frameLocator('iframe').locator('#prize').filter({ hasText: text })
    await result.waitFor({ state: 'attached' })
    await result.waitFor()
  }
  await prize(owner, '私有奖品')
  await click(editor, '编辑记录')
  assert.ok(await editor.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await editor.getByLabel('记录内容').fill('{"prize":"最新奖品"}')
  await click(editor, '保存记录')
  await prize(owner, '最新奖品')
  console.log('PASS · 实时数据集合与记录、绑定到私有预览、记录更新后刷新预览')

  await click(owner, '发布与域名')
  await field(owner, '选择上线版本').selectOption(String(saved.version))
  await click(owner, '发布应用')
  await click(owner, '确认发布')
  const link = await field(owner, '内置链接').inputValue()
  assert.equal(link, origin + '/view.html#live=' + project.id)
  const guest = await open()
  await guest.goto(link)
  await guest.frameLocator('iframe').getByRole('heading', { name: '共同编辑' }).waitFor()
  await prize(guest, '未绑定')
  const live = origin + '/api/cloud/live/' + project.id
  assert.equal((await (await guest.request.get(live)).json()).html, html + note)
  assert.equal((await guest.request.get(endpoint + '/live')).status(), 401)
  assert.equal((await guest.request.get(endpoint + '/data')).status(), 401)
  console.log('PASS · 访客只读发布版本，无法访问草稿及私有数据')

  await click(editor, '代码')
  await click(owner, '邀请协作者')
  await field(owner, '更改 协作同学 的权限').selectOption('viewer')
  await click(owner, '确认更改')
  await editor.locator('[aria-label="协作源码"][contenteditable="false"]').waitFor()
  const denied = await editor.request.post(endpoint + '/live/save', {
    headers: { Origin: origin },
    data: { name: project.name, clock: draft.clock, version: saved.version },
  })
  assert.equal(denied.status(), 403)
  await click(owner, '代码')
  await source(owner).focus()
  await source(owner).press('End')
  await owner.keyboard.insertText('<!-- 未发布的调整 -->')
  await waitSource(editor, '未发布的调整')
  assert.equal((await (await guest.request.get(live)).json()).html, html + note)
  await click(owner, '邀请协作者')
  await click(owner, '移除 协作同学')
  await click(owner, '确认移除')
  await source(editor).waitFor({ state: 'detached' })
  assert.equal((await editor.request.get(endpoint + '/live')).status(), 403)
  assert.equal((await editor.request.get(endpoint + '/data')).status(), 403)
  console.log('PASS · 降级后仍收到更新，移除后失去访问权限')

  await click(owner, '发布与域名')
  await click(owner, '下线')
  await click(owner, '确认下线')
  await field(owner, '内置链接').waitFor({ state: 'detached' })
  await guest.reload()
  await guest.getByRole('heading', { name: '无法打开作品' }).waitFor()
  assert.equal((await guest.request.get(live)).status(), 404)
  assert.deepEqual(errors, [])
  console.log('PASS · 下线后新访问失效')
} finally {
  try {
    await browser?.close()
  } finally {
    if (service.exitCode === null && service.signalCode === null) service.kill()
    await stopped
    await rm(directory, { recursive: true, force: true })
  }
}
