import sharp from 'sharp'
import { decodeRaster } from './image-encoder.mjs'

function invalid() {
  throw Object.assign(Error('扩图未能形成完整全景。'), { code: 'INVALID_PANORAMA' })
}

async function source(bytes) {
  const { data, info } = await decodeRaster(bytes, true).catch(invalid)
  const { width, height } = info
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) invalid()
  return sharp(data, { raw: { width, height, channels: 4 } }).removeAlpha()
}

// Both wings use coordinates running from the outside edge towards the centre.
// Only the indexing direction changes. Neither the references nor the finished
// panorama contain any mirrored scenery.
function pixel(width, right) {
  return (x, y) => (y * width + (right ? width - 1 - x : x)) * 3
}

function distance(a, i, b, j) {
  return Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2])
}

// Reject a returned mask or an unpainted rectangular section of the canvas.
function checkFill(panel, index, extent, height) {
  const tile = Math.max(4, Math.floor(height / 20))
  for (let y = 0; y + tile <= height; y += tile)
    for (let x = 0; x + tile <= extent; x += tile) {
      let gray = 0
      for (let v = 0; v < tile; v += 2)
        for (let u = 0; u < tile; u += 2) {
          const i = index(x + u, y + v)
          if (Math.max(...[0, 1, 2].map((c) => Math.abs(panel[i + c] - 128))) <= 6) gray++
        }
      if (gray >= Math.ceil(tile / 2) ** 2 * 0.98) invalid()
    }
}

// Align translated overlaps, preferring no displacement for flat sky or snow.
// Bound the search in image space and sample a fixed density across the overlap.
function align(error, overlap, height) {
  const range = Math.floor(height * 0.035)
  const stride = Math.max(1, Math.ceil(height / 80))
  let best = Infinity,
    dx = 0,
    dy = 0
  for (let v = -range; v <= range; v++)
    for (let u = -range; u <= range; u++) {
      let score = 0,
        n = 0
      for (let y = range; y < height - range; y += stride)
        for (let x = 2 * range; x < overlap - range; x += stride) {
          score += Math.min(error(x, y, u, v), 180)
          n++
        }
      score = score / n + (Math.abs(u) + Math.abs(v)) / stride
      if (score < best) {
        best = score
        dx = u
        dy = v
      }
    }
  return { dx, dy }
}

// Least-error top-to-bottom path. Only the outer portion of the overlap
// participates, keeping the central subject untouched even after a loose edit.
function seam(width, height, cost) {
  const parent = new Int8Array(width * height)
  let totals = new Float64Array(width),
    row = totals.slice()
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let prev = x
      if (x && totals[x - 1] + 2 < totals[prev]) prev = x - 1
      if (x + 1 < width && totals[x + 1] + 2 < totals[prev]) prev = x + 1
      parent[y * width + x] = prev - x
      row[x] = totals[prev] + cost(x, y) + (prev === x ? 0 : 2)
    }
    ;[row, totals] = [totals, row]
  }
  const path = new Int32Array(height)
  let x = totals.indexOf(Math.min(...totals))
  for (let y = height - 1; y >= 0; y--) {
    path[y] = x
    x += parent[y * width + x]
  }
  return path
}

export async function panoramaPlan(bytes) {
  const image = await source(bytes)
  const { width, height } = await image.metadata()
  // One 32:18 centre, two 27:18 edit canvases. 16 units of new scenery
  // + 11 units of context on each side produce exactly 64:18.
  const scale = Math.floor(Math.min(width / 32, height / 18))
  if (scale < 2) invalid()
  const w = 32 * scale,
    h = 18 * scale,
    side = 27 * scale,
    extent = 16 * scale,
    overlap = 11 * scale
  const center = await image
    .extract({
      left: Math.floor((width - w) / 2),
      top: Math.floor((height - h) / 2),
      width: w,
      height: h,
    })
    .raw()
    .toBuffer()
  const raw = { width: w, height: h, channels: 3 }
  const reference = (right) =>
    sharp(center, { raw })
      .extract({ left: right ? w - overlap : 0, top: 0, width: overlap, height: h })
      .extend({ [right ? 'right' : 'left']: extent, background: '#808080' })
      .png()
      .toBuffer()

  async function match(bytes, right) {
    const edit = await source(bytes)
    const size = await edit.metadata()
    if (Math.abs(size.width / size.height - 1.5) > 0.35 || size.height < h / 3) invalid()
    const panel = await edit.resize(side, h, { fit: 'cover' }).raw().toBuffer()
    const at = pixel(side, right),
      original = pixel(w, right)
    checkFill(panel, at, extent, h)
    const error = (x, y, u, v) => distance(center, original(x, y), panel, at(x + extent + u, y + v))
    const { dx, dy } = align(error, overlap, h)
    return { panel, at, error, dx, dy, right }
  }

  async function compose(left, right) {
    const wings = await Promise.all([match(left, false), match(right, true)])
    // Crop only the uncovered border after registration. Never stretch, blur
    // or repeat edge pixels to compensate for a shifted edit.
    const inset = Math.max(...wings.map(({ dx, dy }) => Math.ceil(Math.max(-dx / 16, Math.abs(dy) / 4.5))))
    const width = w * 2 - 32 * inset,
      height = h - 9 * inset
    const trim = 16 * inset,
      top = Math.floor(inset * 4.5)
    const data = Buffer.alloc(width * height * 3)
    for (let y = 0; y < height; y++) {
      const start = (y + top) * w * 3
      center.copy(data, (y * width + extent - trim) * 3, start, start + w * 3)
    }
    for (const { panel, at, error, dx, dy, right } of wings) {
      const dest = pixel(width, right)
      const begin = 2 * scale
      const path = seam(5 * scale, height, (x, y) => error(x + begin, y + top, dx, dy))
      for (let y = 0; y < height; y++) {
        const edge = path[y] + begin
        const radius = Math.max(1, Math.round(h / 180))
        for (let x = trim - extent; x < edge + radius; x++) {
          const p = at(x + extent + dx, y + top + dy)
          const i = dest(x + extent - trim, y)
          const t = Math.max(0, (x - edge + radius) / (2 * radius))
          for (let c = 0; c < 3; c++) data[i + c] = Math.round(panel[p + c] * (1 - t) + data[i + c] * t)
        }
      }
    }
    return { data, info: { width, height, channels: 3 } }
  }
  const [left, right] = await Promise.all([reference(false), reference(true)])
  return { left, right, compose }
}
