import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { gzipSync, gunzipSync } from 'node:zlib'
import { randomBytes } from 'node:crypto'
import { transformWithEsbuild } from 'vite'
import { MAX_HTML } from '../src/limits.mjs'

// The supported Node 22.12 release cannot import .ts without extra flags.
const file = new URL('../src/share-codec.ts', import.meta.url)
const source = await readFile(file, 'utf8')
const { code } = await transformWithEsbuild(
  source.replace('./limits.mjs', new URL('./limits.mjs', file).href),
  'share-codec.ts',
  { target: 'es2022' },
)
const { encodePage, decodePage, LinkTooLong } = await import(
  'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
)

const prefix = 'app=1.'
const link = (bytes) => prefix + bytes.toString('base64url')
const sample = '\uFEFF<!doctype html>\r\n<html lang="zh"><body>山雾☕️🗻 # ? & % / e\u0301</body></html>'

test('portable snapshots contain exactly the supplied UTF-8 page, including BOM and line breaks', async () => {
  const coffee = await readFile(new URL('../src/examples/coffee-v3.html', import.meta.url), 'utf8')
  for (const html of [sample, coffee]) {
    const fragment = await encodePage(html)
    assert.match(fragment, /^app=1\.[A-Za-z0-9_-]+$/)
    const url = new URL('https://example.org/demo/#' + fragment)
    assert.equal(await decodePage(url.hash.slice(1)), html)
    assert.equal(gunzipSync(Buffer.from(fragment.slice(prefix.length), 'base64url')).toString(), html)
    assert.equal(await decodePage(link(gzipSync(html))), html)
  }
})

test('16 MiB counts UTF-8 bytes and is independent of the compressed link limit', async () => {
  assert.equal(MAX_HTML, 16 * 1024 * 1024)
  const html = '🌏'.repeat(MAX_HTML / 4)
  assert.equal(await decodePage(await encodePage(html)), html)
  await assert.rejects(encodePage(html + 'a'), /16 MiB/)
  await assert.rejects(encodePage('x'.repeat(MAX_HTML + 1)), /16 MiB/)
  await assert.rejects(encodePage('\ud800'), /无效字符/)
  await assert.rejects(encodePage('  \n'), /先生成/)
})

test('the full serialized address fits through its exact last byte and large images report an export option', async () => {
  const addressLimit = 2 * 1024 * 1024
  const fragment = await encodePage(sample)
  const viewerLength = addressLimit - fragment.length - 1
  assert.equal(await encodePage(sample, viewerLength), fragment)
  await assert.rejects(encodePage(sample, viewerLength + 1), LinkTooLong)
  const large = '<img src="data:image/png;base64,' + randomBytes(2 * 1024 * 1024).toString('base64') + '">'
  await assert.rejects(encodePage(large), /导出 HTML/)
  await assert.rejects(decodePage(prefix + 'A'.repeat(addressLimit)), /作品链接已损坏/)
})

test('decode rejects extra fields, incompatible versions, malformed base64url, CRC errors and invalid UTF-8', async () => {
  const fragment = await encodePage(sample)
  const corrupt = gzipSync(sample)
  corrupt[corrupt.length - 8] ^= 1
  for (const value of [
    '',
    prefix,
    '#' + fragment,
    'app=2.' + fragment.slice(prefix.length),
    fragment + '=',
    fragment + '&a=b',
    fragment + '\n',
    fragment.slice(0, -1),
    prefix + 'A'.repeat(400000),
    link(corrupt),
    link(gzipSync(Buffer.of(0xff))),
    link(gzipSync(' ')),
  ]) {
    await assert.rejects(decodePage(value), /作品链接已损坏/)
  }
})

test('inflation is bounded even when the gzip trailer understates the output size', async () => {
  const bomb = gzipSync('x'.repeat(MAX_HTML + 1))
  await assert.rejects(decodePage(link(bomb)), /作品链接已损坏/)
  bomb.writeUInt32LE(1, bomb.length - 4)
  await assert.rejects(decodePage(link(bomb)), /作品链接已损坏/)
})
