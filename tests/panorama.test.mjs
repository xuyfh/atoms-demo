import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { panoramaPlan } from '../server/panorama.mjs'
import { encodeRaster } from '../server/image-encoder.mjs'

const unit = 10
const width = 64 * unit,
  height = 18 * unit
const centerX = 16 * unit,
  panelWidth = 27 * unit
// An asymmetric test chart with enough high-frequency structure to check
// registration, orientation and preservation using exact channel comparisons.
function chart(x, y) {
  return [(x + y * 13) & 255, (17 * x + y * 33) & 255, (x * 7 + y) & 255]
}
function raw(start, top, width, height, color = chart) {
  const data = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(color(x + start, y + top), 3 * (y * width + x))
  return data
}
function raster(x, y, width, h = height, color) {
  return sharp(raw(x, y, width, h, color), { raw: { width, height: h, channels: 3 } })
    .png()
    .toBuffer()
}
const plan = async () => panoramaPlan(await raster(centerX - 2, -1, centerX * 2 + 4, height + 2))

test('outpainting references contain opposite edges of the 16:9 centre and filled panels produce a 32:9 panorama', async () => {
  const { left, right, compose } = await plan()
  for (const [input, start] of [
    [left, 0],
    [right, width - panelWidth],
  ]) {
    const { data, info } = await sharp(input).raw().toBuffer({ resolveWithObject: true })
    assert.equal(info.width, panelWidth)
    assert.equal(info.height, height)
    const ideal = raw(start, 0, panelWidth, height, (x, y) =>
      x < centerX || x >= width - centerX ? [128, 128, 128] : chart(x, y),
    )
    assert.ok(data.equals(ideal))
  }
  const output = await compose(
    await raster(0, 0, panelWidth),
    await raster(width - panelWidth, 0, panelWidth),
  )
  assert.deepEqual(output.info, { width, height, channels: 3 })
  assert.ok(output.data.equals(raw(0, 0, width, height)))
  const encoded = await encodeRaster(output, 95 * 1024)
  assert.ok(encoded.src.length <= 95 * 1024)
})

test('small horizontal and vertical translations are registered without scaling or reflected borders', async () => {
  const { compose } = await plan()
  const output = await compose(
    await raster(2, -3, panelWidth),
    await raster(width - panelWidth - 2, 2, panelWidth),
  )
  const { info, data } = output
  assert.equal(info.width * 9, info.height * 32)
  assert.ok(
    data.equals(
      raw((width - info.width) / 2, Math.floor((height - info.height) / 2), info.width, info.height),
    ),
  )
})

test('a seam can pass around changes made by the editor inside the preserved overlap', async () => {
  const { compose } = await plan()
  const left = await raster(0, 0, panelWidth, height, (x, y) =>
    x >= centerX + 40 && y < 40 ? [255, 0, 0] : chart(x, y),
  )
  const output = await compose(left, await raster(width - panelWidth, 0, panelWidth))
  assert.ok(output.data.equals(raw(0, 0, width, height)))
})

test('rejects unfilled placeholders, invalid, transparent or wrongly oriented panels', async () => {
  const { left, right, compose } = await plan()
  const panel = await raster(width - panelWidth, 0, panelWidth)
  const bad = { code: 'INVALID_PANORAMA' }
  await assert.rejects(compose(left, panel), bad)
  await assert.rejects(compose(panel, right), bad)
  await assert.rejects(compose(Buffer.alloc(10), panel), bad)
  await assert.rejects(compose(panel, await raster(0, 0, 120)), bad)
  const transparent = await sharp({ create: { width: panelWidth, height, channels: 4, background: '#0000' } })
    .png()
    .toBuffer()
  await assert.rejects(compose(panel, transparent), bad)
  await assert.rejects(panoramaPlan(Buffer.alloc(1)), bad)
})
