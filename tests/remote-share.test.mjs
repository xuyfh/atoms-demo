import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { randomBytes } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { transformWithEsbuild } from 'vite'
import { MAX_HTML } from '../src/limits.mjs'

async function transpile(name, imports = {}) {
  const file = new URL('../src/' + name + '.ts', import.meta.url)
  let src = (await readFile(file, 'utf8')).replace('./limits.mjs', new URL('./limits.mjs', file).href)
  for (const [specifier, url] of Object.entries(imports)) src = src.replace(specifier, url)
  const { code } = await transformWithEsbuild(src, file.pathname, { target: 'es2022' })
  return 'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
}
const codec = await transpile('share-codec')
const remote = await transpile('remote-share', { './share-codec': codec })
const { uploadShare, loadShare, encryptShare, uploadCiphertext, shareFragment } = await import(remote)
const receipt = { commit: 'a'.repeat(40), id: '5'.repeat(32) }
const path =
  'https://raw.githubusercontent.com/xuyfh/atoms-demo/' + receipt.commit + '/objects/' + receipt.id + '.bin'
const sample = '\uFEFF<!doctype html>\r\n<html lang="zh"><body>山雾☕️🗻 # ? & % / e\u0301</body></html>'

test('a large page survives publication outside the URL, without sending the key or source', async (t) => {
  const html = sample + '<!--' + randomBytes(1800000).toString('base64') + '-->'
  const requests = []
  let packet
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push([url, init])
    if (url === '/api/share') {
      packet = init.body
      return Response.json(receipt)
    }
    return new Response(packet)
  })
  const fragment = await uploadShare(html)
  assert.match(fragment, /^cloud=1\.[a-f0-9]{40}\.[a-f0-9]{32}\.[\w-]{43}$/)
  assert.equal(await loadShare(fragment), html)
  const key = fragment.split('.').at(-1)
  assert.ok(!Buffer.from(packet).includes(Buffer.from(key, 'base64url')))
  assert.ok(!Buffer.from(packet).includes(Buffer.from(sample)))
  assert.equal(requests.length, 2)
  const [[post, upload], [url, get]] = requests
  assert.equal(post, '/api/share')
  assert.equal(upload.method, 'POST')
  assert.equal(upload.mode, 'same-origin')
  assert.equal(upload.headers['Content-Type'], 'application/octet-stream')
  assert.equal(url, path)
  assert.equal(get.credentials, 'omit')
  assert.equal(get.referrerPolicy, 'no-referrer')
  assert.equal(get.redirect, 'error')
  assert.ok(!JSON.stringify({ post, headers: upload.headers, url, get }).includes(key))
})

test('fresh keys and nonces, independent relay, delayed visibility and authenticated content', async (t) => {
  const a = await encryptShare(sample)
  const b = await encryptShare(sample)
  assert.notEqual(a.key, b.key)
  assert.notDeepEqual(a.bytes.subarray(0, 12), b.bytes.subarray(0, 12))
  let downloads = 0
  const requests = t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/api/share') return Response.json(receipt)
    if (++downloads === 1) return new Response(null, { status: 404 })
    return new Response(a.bytes)
  })
  const link = shareFragment(a.key, await uploadCiphertext(a.bytes))
  assert.equal(await loadShare(link), sample)
  assert.equal(downloads, 2)
  assert.ok(requests.mock.calls[2].arguments[0].startsWith(path + '?retry='))
  await assert.rejects(loadShare(shareFragment(b.key, receipt)), /无法验证/)
  a.bytes[a.bytes.length - 1] ^= 1
  await assert.rejects(loadShare(link), /无法验证/)
})

test('bad paths, non-canonical keys and invalid input are rejected without any requests', async (t) => {
  const requests = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('unexpected request')
  })
  const link = shareFragment('A'.repeat(43), receipt)
  for (const value of [
    '#' + link,
    link + '=',
    link.replace('1.', '2.'),
    link.replace(receipt.commit, '../not-a-commit'),
    link.replace(receipt.id, 'B'.repeat(32)),
    link.slice(0, -1) + 'B',
    link + '?extra',
  ])
    await assert.rejects(loadShare(value), /分享链接无效/)
  await assert.rejects(uploadShare('\ud800'), /无效字符/)
  await assert.rejects(uploadShare('界'.repeat(Math.ceil(MAX_HTML / 3))), /16 MiB/)
  await assert.rejects(uploadCiphertext(new Uint8Array(28)), /作品数据无效/)
  assert.equal(requests.mock.callCount(), 0)
})

test('receipt and storage errors do not become links or reflect service messages', async (t) => {
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({ ...receipt, id: '../foo' }))
  await assert.rejects(uploadShare(sample), /作品编号/)
  requests.mock.mockImplementation(async () => new Response('private error', { status: 429 }))
  await assert.rejects(uploadShare(sample), /正在发布/)
})

test('download and decompression limits hold even for packet bodies without Content-Length', async (t) => {
  const { key } = await encryptShare(sample)
  const link = shareFragment(key, receipt)
  const requests = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(new Uint8Array(MAX_HTML + 65537)),
  )
  await assert.rejects(loadShare(link), /无法读取/)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const secret = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, [
    'encrypt',
  ])
  const payload = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    secret,
    gzipSync('x'.repeat(MAX_HTML + 1)),
  )
  const packet = Buffer.concat([iv, Buffer.from(payload)])
  requests.mock.mockImplementation(async () => new Response(packet))
  await assert.rejects(loadShare(link), /无法验证/)
})
