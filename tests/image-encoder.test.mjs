import assert from 'node:assert/strict'
import test from 'node:test'
import { crc32 } from 'node:zlib'
import sharp from 'sharp'
import { encodeImage } from '../server/image-encoder.mjs'

const prefix = 'data:image/webp;base64,'
const solid = (width, height) =>
  sharp({ create: { width, height, channels: 4, background: { r: 44, g: 88, b: 186, alpha: 0.5 } } })

async function converted(input, budget) {
  const { src, width, height } = await encodeImage(input, budget)
  assert.ok(src.startsWith(prefix) && Buffer.byteLength(src) <= budget)
  const actual = sharp(Buffer.from(src.slice(prefix.length), 'base64'))
  const info = await actual.metadata()
  assert.equal(info.format, 'webp')
  assert.deepEqual([width, height], [info.width, info.height])
  assert.equal(info.exif, undefined)
  return { actual, width, height }
}

test('encoding fits the frame without cropping and preserves colour through partial transparency', async () => {
  const input = await solid(1728, 1152).png().toBuffer()
  const { actual, width, height } = await converted(input, 130 * 1024)
  assert.deepEqual([width, height], [1536, 1024])
  const pixels = await actual.raw().toBuffer()
  const [r, g, b, a] = pixels.subarray(0, 4)
  assert.ok(Math.abs(r - 44) < 6 && Math.abs(g - 88) < 6 && Math.abs(b - 186) < 6)
  assert.equal(a, 128)
})

test('small images stay small and JPEG orientation is baked in before metadata removal', async () => {
  const photo = await solid(48, 24).withMetadata({ orientation: 6 }).jpeg().toBuffer()
  const { width, height } = await converted(photo, 5000)
  assert.deepEqual([width, height], [24, 48])
  const webp = await solid(30, 30).webp().toBuffer()
  const icon = await converted(webp, 5000)
  assert.deepEqual([icon.width, icon.height], [30, 30])
})

test('a detailed image is resized to fit the entire data URL within the caller budget', async () => {
  const raw = Buffer.alloc(960 * 640 * 3)
  let seed = 42
  for (let i = 0; i < raw.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    raw[i] = seed >>> 24
  }
  const input = await sharp(raw, { raw: { width: 960, height: 640, channels: 3 } })
    .png()
    .toBuffer()
  const { width, height } = await converted(input, 50001)
  assert.ok(width > 1 && width < 960)
  assert.ok(Math.abs(width - height * 1.5) <= 1)
})

test('invalid and impossibly small budgets never return a partial URI', async () => {
  const input = await solid(2, 2).png().toBuffer()
  for (const budget of [-1, 0, 1.5, Infinity, NaN, '5000', prefix.length + 7]) {
    await assert.rejects(encodeImage(input, budget), /剩余空间/)
  }
})

test('paths, malformed input, oversized dimensions and animated containers fail with safe messages', async () => {
  const png = await solid(8, 8).png().toBuffer()
  // Insert the APNG animation control chunk immediately after IHDR.
  const control = Buffer.alloc(20)
  control.writeUInt32BE(8, 0)
  control.write('acTL', 4)
  control.writeUInt32BE(2, 8)
  control.writeUInt32BE(crc32(control.subarray(4, 16)), 16)
  const apng = Buffer.concat([png.subarray(0, 33), control, png.subarray(33)])
  const raw = Buffer.alloc(8 * 16 * 3, 255)
  raw.fill(0, 8 * 8 * 3)
  const animation = await sharp(raw, { raw: { width: 8, height: 16, channels: 3, pageHeight: 8 } })
    .webp({ delay: [100, 100] })
    .toBuffer()
  assert.equal((await sharp(animation).metadata()).pages, 2)
  const tooWide = await solid(8193, 1).png().toBuffer()
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"></svg>')
  for (const bad of ['PRIVATE.png', svg, png.subarray(0, -20), tooWide, apng, animation]) {
    await assert.rejects(encodeImage(bad, 5000), {
      message: '请使用完整的静态 PNG、JPEG 或 WebP 图片，并检查图片尺寸。',
    })
  }
})
