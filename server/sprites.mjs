import sharp from 'sharp'
import { decodeRaster, encodeRaster } from './image-encoder.mjs'

function invalidSheet() {
  return Object.assign(Error('图集缺少独立的透明素材，请保持每件物品完整、互相分开，并使用透明背景。'), {
    code: 'INVALID_SPRITE_LAYOUT',
  })
}

// Accept a flat matte only if the entire border is opaque and the same colour.
// Remove only matching, edge-connected pixels. Matching interior decorations
// and enclosed white highlights must remain intact.
function removeMatte(data, width, height) {
  const size = width * height
  let transparent = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] <= 8) transparent++
  if (transparent >= size * 0.05) return false
  if (transparent) throw invalidSheet()
  const [r, g, b] = data
  const distance = (i) =>
    Math.max(Math.abs(data[i] - r), Math.abs(data[i + 1] - g), Math.abs(data[i + 2] - b))
  for (let n = 0; n < size; n++) {
    if (n >= width && n < size - width && n % width !== 0 && n % width !== width - 1) continue
    if (data[n * 4 + 3] < 250 || distance(n * 4) > 6) throw invalidSheet()
  }
  const queue = new Uint32Array(size)
  let count = 0
  function visit(n) {
    const i = n * 4
    if (data[i + 3] < 245 || distance(i) > 9) return
    queue[count++] = n
    data[i + 3] = 0
  }
  visit(0)
  for (let i = 0; i < count; i++) {
    const n = queue[i]
    if (n >= width) visit(n - width)
    if (n < size - width) visit(n + width)
    if (n % width) visit(n - 1)
    if (n % width < width - 1) visit(n + 1)
  }
  if (count < size * 0.05) throw invalidSheet()
  return true
}

// Search near each expected divider for a valley in the alpha projection.
// Split rows first, since icons in different rows may have different centres.
function dividers(data, width, top, bottom, count, horizontal) {
  const span = horizontal ? bottom - top : width
  if (count === 1) return [0, span]
  const peak = new Uint8Array(span)
  const sum = new Uint32Array(span)
  for (let y = top; y < bottom; y++) {
    for (let x = 0; x < width; x++) {
      const a = data[4 * (y * width + x) + 3]
      const n = horizontal ? y - top : x
      peak[n] = Math.max(peak[n], a)
      sum[n] += a
    }
  }
  const result = [0]
  const stride = span / count
  for (let k = 1; k < count; k++) {
    const centre = k * stride
    let best = -1,
      score = Infinity
    for (let n = Math.ceil(centre - 0.35 * stride); n <= centre + 0.35 * stride; n++) {
      if (peak[n] > 64) continue
      const cost = sum[n] + Math.abs(n - centre) / stride
      if (cost < score) {
        score = cost
        best = n
      }
    }
    if (best === -1) throw invalidSheet()
    result.push(best)
  }
  result.push(span)
  return result
}

// A wrong grid can still have clean cuts at every requested divider. Reject
// extra gutters inside a cell only if both sides carry substantial opacity.
// Ignore single-pixel seams and small detached highlights. A thin visible
// connector counts as part of the object, even when it isn't fully opaque.
function hasExtraGutter(projection, opacity) {
  let before = 0,
    gap = 0
  for (const value of projection) {
    if (value) {
      before += value
      gap = 0
    } else if (++gap >= 2 && Math.min(before, opacity - before) >= opacity / 5) return true
  }
  return false
}

function bounds(data, width, x0, y0, x1, y1) {
  const columns = new Uint32Array(x1 - x0)
  const rows = new Uint32Array(y1 - y0)
  let left = x1,
    right = x0,
    top = y1,
    bottom = y0,
    opacity = 0,
    solid = 0
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const a = data[4 * (y * width + x) + 3]
      if (a >= 128) solid++
      if (a < 8) continue
      columns[x - x0] += a
      rows[y - y0] += a
      opacity += a
      left = Math.min(left, x)
      right = Math.max(right, x + 1)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + 1)
    }
  }
  if (solid < Math.max(12, 0.01 * (x1 - x0) * (y1 - y0)) || right <= left || bottom <= top)
    throw invalidSheet()
  if (hasExtraGutter(columns, opacity) || hasExtraGutter(rows, opacity)) throw invalidSheet()
  return { left, top, width: right - left, height: bottom - top }
}

export async function encodeSprites(input, budget, { columns, rows } = {}) {
  if (![1, 2, 3].includes(columns) || ![1, 2].includes(rows)) throw Error('图集行列无效。')
  const { data, info } = await decodeRaster(input, true)
  const { width, height, channels } = info
  if (channels !== 4 || width < columns * 12 || height < rows * 12) throw invalidSheet()
  const matted = removeMatte(data, width, height)
  const ys = dividers(data, width, 0, height, rows, true)
  const boxes = []
  for (let row = 0; row < rows; row++) {
    const [top, bottom] = [ys[row], ys[row + 1]]
    const xs = dividers(data, width, top, bottom, columns, false)
    for (let col = 0; col < columns; col++) boxes.push(bounds(data, width, xs[col], top, xs[col + 1], bottom))
  }
  const longest = Math.max(...boxes.map((box) => Math.max(box.width, box.height)))
  const cell = Math.min(Math.ceil(longest * 1.1), Math.floor(1536 / columns), Math.floor(1024 / rows))
  const inner = cell - 2 * Math.ceil(cell * 0.045)
  const atlas = { width: columns * cell, height: rows * cell, channels: 4 }
  const pixels = Buffer.alloc(atlas.width * atlas.height * 4)
  const frames = []
  for (const [i, box] of boxes.entries()) {
    const tile = await sharp(data, { raw: { width, height, channels } })
      .extract(box)
      .resize({ width: inner, height: inner, fit: 'inside' })
      .raw()
      .toBuffer({ resolveWithObject: true })
    const { width: w, height: h } = tile.info
    const x = (i % columns) * cell + Math.floor((cell - w) / 2)
    const y = Math.floor(i / columns) * cell + Math.floor((cell - h) / 2)
    frames.push({ x: (x % cell) / cell, y: (y % cell) / cell, width: w / cell, height: h / cell })
    for (let line = 0; line < h; line++)
      tile.data.copy(pixels, 4 * ((y + line) * atlas.width + x), line * w * 4, (line + 1) * w * 4)
  }
  const grid = { columns, rows }
  const output = await encodeRaster({ data: pixels, info: atlas }, budget, grid)
  return { ...output, ...grid, frames, ...(matted ? { matted: true } : {}) }
}
