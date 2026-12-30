import sharp from 'sharp'

const prefix = 'data:image/webp;base64,'
const png = Buffer.from('89504e470d0a1a0a', 'hex')
const maxPixels = 4096 * 4096
export const maxImageBytes = 32 * 1024 * 1024

// Check the container before passing input to a decoder. A PNG decoder can
// silently return just the first frame of an APNG, even with pages === 1.
function stillFormat(input) {
  if (!Buffer.isBuffer(input) || input.length > maxImageBytes || input.length < 12) return
  if (input.subarray(0, 8).equals(png)) {
    for (let offset = 8; offset + 12 <= input.length; ) {
      const length = input.readUInt32BE(offset)
      const chunk = input.toString('latin1', offset + 4, offset + 8)
      if (chunk === 'acTL') return
      if (chunk === 'IDAT') return 'png'
      offset += length + 12
    }
    return
  }
  if (input.readUIntBE(0, 3) === 0xffd8ff) return 'jpeg'
  if (input.toString('latin1', 0, 4) === 'RIFF' && input.toString('latin1', 8, 12) === 'WEBP') {
    if (input.toString('latin1', 12, 16) === 'VP8X' && input[20] & 2) return
    return 'webp'
  }
}

async function raster(input, format, rgba) {
  const decoder = sharp(input, { limitInputPixels: maxPixels })
  const meta = await decoder.metadata()
  if (meta.format !== format || meta.pages > 1 || Math.max(meta.width, meta.height) > 8192) return
  // Decode once. Subsequent attempts resize the same pixels, never a lossy
  // intermediate. Baking in orientation lets WebP drop all source metadata.
  if (rgba) decoder.toColourspace('srgb').ensureAlpha()
  return decoder
    .autoOrient()
    .resize({ width: 1536, height: 1024, fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true })
}

export async function decodeRaster(input, rgba = false) {
  const format = stillFormat(input)
  const source = format && (await raster(input, format, rgba).catch(() => undefined))
  if (!source) throw Error('请使用完整的静态 PNG、JPEG 或 WebP 图片，并检查图片尺寸。')
  return source
}

export async function encodeImage(input, budget) {
  return encodeRaster(await decodeRaster(input), budget)
}

// The image in the HTML is the composited RGB raster at its original size.
// Only the model's visual reference travels over MCP as a small WebP.
export async function encodePanorama({ data, info }, budget) {
  const header = 'data:image/png;base64,'
  const { width, height, channels } = info
  const bytes = await sharp(data, { raw: { width, height, channels } }).png().toBuffer()
  if (header.length + 4 * Math.ceil(bytes.length / 3) > budget) throw Error('高清全景超出页面可用空间。')
  const preview = await encodeRaster({ data, info }, 128 * 1024)
  return { src: header + bytes.toString('base64'), width, height, preview: preview.src }
}

export async function encodeRaster(source, budget, grid) {
  const oversized = '图片无法压缩到网页剩余空间内，请减少素材。'
  if (!Number.isSafeInteger(budget) || budget <= prefix.length) throw Error(oversized)
  // Three payload bytes use four ASCII bytes, including base64 padding.
  const limit = 3 * Math.floor((budget - prefix.length) / 4)

  // Sharp reports whether resizing used premultiplication internally. Its
  // output pixels are straight alpha, so do not forward that flag as raw input.
  const { width, height, channels } = source.info
  const raw = { width, height, channels }
  let size = Math.max(width, height)
  for (const quality of [86, 78, 74, 70, 66, 62]) {
    // Keep atlas cell boundaries on integer pixels on every size attempt.
    const cell = grid && Math.floor(size / Math.max(grid.columns, grid.rows))
    if (grid && cell < 12) break
    const resize = grid
      ? { width: cell * grid.columns, height: cell * grid.rows, fit: 'fill' }
      : { width: size, height: size, fit: 'inside' }
    const { data, info } = await sharp(source.data, { raw })
      .resize(resize)
      .webp({ quality, alphaQuality: grid ? 90 : 100, effort: 4 })
      .toBuffer({ resolveWithObject: true })
      .catch(() => {
        throw Error('无法压缩这张图片，请重新生成。')
      })
    if (data.length <= limit) {
      return { src: prefix + data.toString('base64'), width: info.width, height: info.height }
    }
    // For a small overrun try reducing quality alone. Otherwise scale by the
    // measured byte ratio to avoid a long series of full-resolution encodes.
    if (quality === 86 && data.length <= limit * 1.4) continue
    const scale = Math.sqrt(limit / data.length) * (quality === 86 ? 1.15 : 1)
    size = Math.max(1, Math.floor(size * Math.min(0.94, scale)))
  }
  throw Error(oversized)
}
