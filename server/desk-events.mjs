import { createHash } from 'node:crypto'
import { imageFormat } from '../src/inline-image.mjs'
import { MAX_HTML } from '../src/limits.mjs'

// One small preview per completed tool action. The page retains the original.
// Use the full data URI digest, not completion order, to rejoin parallel results.
async function thumbnail(image) {
  if (!imageFormat(image.src) || image.src.length > MAX_HTML) throw Error('无效的团队图片。')
  const { default: sharp } = await import('sharp')
  const source = Buffer.from(image.src.slice(image.src.indexOf(',') + 1), 'base64')
  const originalDigest = createHash('sha256').update(image.src).digest('hex')
  const grid = image.columns && image.rows ? Math.max(image.columns, image.rows) : 1
  for (const side of [420, 288, 168]) {
    const size = Math.floor(side / grid) * grid
    const data = await sharp(source, { limitInputPixels: 24 * 1024 * 1024 })
      .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 74 })
      .toBuffer()
    if (data.length <= 48000)
      return { ...image, src: 'data:image/webp;base64,' + data.toString('base64'), originalDigest }
  }
  throw Error('缩略图过大。')
}

// Preserve the order of first observation even when several encodes race.
// Never put full-size data on the progress stream or on the admin dashboard.
export function createDeskEvents() {
  const rows = new Map()
  const pending = new Set()
  let revision = 0,
    size = 2
  function replace(step) {
    const prev = rows.get(step.id)
    const length = Buffer.byteLength(JSON.stringify(step)) + 1
    const next = size - (prev?.length || 0) + length
    if (next > 740 * 1024) return
    rows.set(step.id, { step, length })
    size = next
    revision++
  }
  function emit(step) {
    if (!rows.has(step.id) && rows.size >= 192) return
    if (step.kind !== 'image' || step.status !== 'done') return replace(step)
    const { src, ...meta } = step.image
    if (!rows.has(step.id)) replace({ ...step, image: meta, status: 'running', ended: undefined })
    const work = thumbnail(step.image)
      .then((image) => replace({ ...step, image }))
      .catch(() =>
        replace({ ...step, image: meta, status: 'failed', detail: '无法制作过程缩略图，请查看交付的网页。' }),
      )
      .finally(() => pending.delete(work))
    pending.add(work)
  }
  return {
    emit,
    snapshot() {
      return { revision, steps: Array.from(rows.values(), (row) => row.step) }
    },
    async flush() {
      await Promise.all([...pending])
    },
  }
}
