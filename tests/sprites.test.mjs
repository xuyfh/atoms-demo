import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { encodeSprites } from '../server/sprites.mjs'

const colors = [
  [220, 35, 45],
  [40, 145, 255],
  [28, 177, 70],
  [250, 155, 41],
  [220, 82, 189],
  [123, 34, 196],
]
async function sheet(width, height, background, draw) {
  const pixels = Buffer.alloc(width * height * 4, Buffer.from(background))
  function fill(x, y, w, h, rgb) {
    const color = Buffer.from([...rgb.slice(0, 3), rgb[3] ?? 255])
    for (let row = y; row < y + h; row++) pixels.fill(color, 4 * (row * width + x), 4 * (row * width + x + w))
  }
  draw(fill, pixels)
  return sharp(pixels, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer()
}

async function decode(input, columns, rows, budget = 50 * 1024) {
  const output = await encodeSprites(input, budget, { columns, rows })
  assert.ok(output.src.startsWith('data:image/webp;base64,'))
  assert.ok(Buffer.byteLength(output.src) <= budget)
  assert.equal(output.columns, columns)
  assert.equal(output.rows, rows)
  const { data, info } = await sharp(Buffer.from(output.src.split(',')[1], 'base64'))
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.equal(info.channels, 4)
  assert.equal(info.width, output.width)
  assert.equal(info.height, output.height)
  const side = info.width / columns
  assert.ok(Number.isInteger(side))
  assert.equal(info.height, side * rows)
  const at = (tile, x, y) => {
    const px = (tile % columns) * side + Math.floor(side * x)
    const py = Math.floor(tile / columns) * side + Math.floor(side * y)
    const i = (py * info.width + px) * 4
    return [...data.subarray(i, i + 4)]
  }
  for (let n = 0; n < rows * columns; n++) {
    for (let j = 0; j < side; j++) {
      for (const [x, y] of [
        [0, j],
        [side - 1, j],
        [j, 0],
        [j, side - 1],
      ])
        assert.equal(at(n, x / side, y / side)[3], 0)
    }
  }
  return { at, side, matted: output.matted }
}
const empty = [0, 0, 0, 0]

test('offset rows and overlapping nominal divisions yield centred, complete prizes in source order', async () => {
  const input = await sheet(360, 240, empty, (fill) => {
    fill(5, 5, 136, 90, colors[0])
    fill(151, 34, 67, 74, colors[1])
    fill(228, 7, 118, 120, colors[2])
    fill(19, 140, 68, 76, colors[3])
    fill(101, 151, 155, 70, colors[4])
    fill(269, 140, 64, 75, colors[5])
  })
  const { at, matted } = await decode(input, 3, 2)
  assert.equal(matted, undefined)
  for (const [n, expected] of colors.entries()) {
    const pixel = at(n, 0.5, 0.5)
    assert.equal(pixel[3], 255)
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(pixel[i] - expected[i]) <= 6)
  }
  // Source rectangle 155x70 should still be wide, with unclipped ends.
  assert.equal(at(4, 0.5, 0.2)[3], 0)
  assert.equal(at(4, 0.08, 0.5)[3], 255)
  assert.equal(at(4, 0.92, 0.5)[3], 255)
})

test('a genuinely flat matte is reported and only edge-connected colour is removed', async () => {
  const input = await sheet(240, 80, [255, 255, 255, 255], (fill) => {
    for (let n = 0; n < 3; n++) {
      fill(10 + n * 80, 10, 60, 60, colors[n])
      fill(28 + n * 80, 28, 24, 24, [255, 255, 255])
    }
  })
  const { at, matted } = await decode(input, 3, 1)
  assert.equal(matted, true)
  for (let n = 0; n < 3; n++) assert.equal(at(n, 0.5, 0.5)[3], 255)
})

test('WebP downscaling stays on the grid even at a tight inline budget', async () => {
  const input = await sheet(960, 640, empty, (_, pixels) => {
    let seed = 42
    for (let i = 0; i < pixels.length; i += 4) {
      const x = ((i / 4) % 960) % 320
      const y = Math.floor(i / 4 / 960) % 320
      if (x < 20 || y < 20 || x >= 300 || y >= 300) continue
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      pixels.writeUInt32BE((seed | 255) >>> 0, i)
    }
  })
  const { side } = await decode(input, 3, 2, 50371)
  assert.ok(side < 280 && side > 32)
})

test('reject extra rows and columns even when all the requested cuts land in transparent gaps', async () => {
  const extraRow = await sheet(300, 200, empty, (fill) => {
    for (let i = 0; i < 6; i++) fill(10 + (i % 3) * 100, 10 + Math.floor(i / 3) * 100, 75, 75, colors[i])
  })
  const extraColumn = await sheet(400, 100, empty, (fill) => {
    for (let i = 0; i < 4; i++) fill(10 + i * 100, 10, 75, 75, colors[i])
  })
  await decode(extraRow, 3, 2)
  for (const input of [extraRow, extraColumn])
    await assert.rejects(encodeSprites(input, 45000, { columns: 3, rows: 1 }), {
      code: 'INVALID_SPRITE_LAYOUT',
    })
})

test('a detached highlight or a thin translucent connector does not split an icon', async () => {
  const input = await sheet(240, 120, empty, (fill) => {
    fill(15, 35, 90, 70, colors[0])
    fill(54, 8, 12, 12, colors[1])
    fill(130, 20, 35, 80, colors[2])
    fill(195, 20, 35, 80, colors[2])
    fill(165, 60, 30, 1, [...colors[2], 40])
  })
  const { at } = await decode(input, 2, 1)
  assert.equal(at(0, 0.5, 0.5)[3], 255)
  assert.equal(at(1, 0.2, 0.5)[3], 255)
  assert.equal(at(1, 0.8, 0.5)[3], 255)
})

test('reject invalid grids, pseudo-transparency, missing, and inseparable objects', async () => {
  const transparent = await sheet(300, 100, empty, () => {})
  const missing = await sheet(300, 100, empty, (fill) => {
    fill(14, 14, 70, 70, colors[0])
    fill(214, 14, 70, 70, colors[2])
  })
  const banner = await sheet(300, 100, empty, (fill) => fill(10, 10, 280, 80, colors[1]))
  const checks = await sheet(300, 100, [255, 255, 255, 255], (fill) => {
    for (let x = 0; x < 30; x++)
      for (let y = x % 2; y < 10; y += 2) fill(10 * x, 10 * y, 10, 10, [210, 210, 210])
  })
  for (const bad of [transparent, missing, banner, checks]) {
    await assert.rejects(encodeSprites(bad, 45000, { columns: 3, rows: 1 }), /透明/)
  }
  for (const columns of ['3', 0, 4, 1.5, NaN])
    await assert.rejects(encodeSprites(transparent, 50000, { columns, rows: 1 }), /行列/)
  await assert.rejects(encodeSprites(Buffer.from('bad'), 45000, { columns: 1, rows: 1 }), /静态/)
})
