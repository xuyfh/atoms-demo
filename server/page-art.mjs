import { readFileSync } from 'node:fs'
import { parse } from 'parse5'
import { MAX_HTML } from './html.mjs'

// The single-user CLI may still use the bundled illustration without a generation session.
const marker = '{{WINTER_SKY}}'
const prefix = 'data:image/avif;base64,'
const image = new URL('../src/examples/winter-sky.avif', import.meta.url)
let source
function winterSky() {
  return (source ??= prefix + readFileSync(image, 'base64'))
}
export const illustration = 'winter-sky.avif'
export const illustrationTitle = '使用内置插画 ' + illustration
export const illustrationGuide =
  '可选的本地插画素材。只有主题适配且符合用户要求时，才可在一个 HTML img 标签中使用 src="{{WINTER_SKY}}"。这是原创的 1536×1024 横向冬夜雪村插画（3:2），画有火车和圣诞树，树顶星星在距上边约 25% 处，底部约 23% 是空雪地。注意窄屏裁切和文字对比，不要遮挡主体。新建圣诞抽奖且没有指定玩法时，优先在这张插画前绘制红、蓝、绿三个独立立体 SVG 礼盒，任选其一，约一秒后揭晓六款虚拟礼物之一。开盒期间锁住选择，关闭结果后把键盘焦点还给原礼盒。请按用户指定的玩法、风格和数量设计，无关项目不要使用此图。保存时工具会自动内联图片，读取和精确编辑时仍用原占位符。每页最多引用一次，须为内联图片预留约 168 KiB。'

// Only splice the literal value of a parsed HTML img src attribute. Reserializing
// even one tag can break exact edits to the rest of the model's document.
function* imageSources(html) {
  const nodes = [parse(html, { sourceCodeLocationInfo: true })]
  while (nodes.length) {
    const node = nodes.pop()
    const children = node.childNodes
    if (children) for (let i = children.length - 1; i >= 0; i--) nodes.push(children[i])
    if (node.tagName !== 'img') continue
    const value = node.attrs.find((a) => a.name === 'src')?.value
    const attr = node.sourceCodeLocation?.attrs?.src
    if (!value || !attr) continue
    const offset = html.slice(attr.startOffset, attr.endOffset).indexOf(value)
    if (offset >= 0) yield { value, start: attr.startOffset + offset }
  }
}

const webp = /^data:image\/webp;base64,[a-z0-9+/]+={0,2}$/i

// Assign page-local identifiers in document order. Keep a single handle for
// identical sources and never consult another project's asset registry.
export function collectImages(html = '') {
  const images = new Map()
  if (!/data:image\/webp;base64,/i.test(html)) return images
  const seen = new Set()
  for (const { value } of imageSources(html)) {
    if (!webp.test(value) || seen.has(value)) continue
    seen.add(value)
    images.set('image-' + (images.size + 1), value)
  }
  return images
}

function substitute(html, edits) {
  if (!edits.length) return html
  const parts = []
  let cursor = 0
  for (const { start, value, replacement } of edits.sort((a, b) => a.start - b.start)) {
    parts.push(html.slice(cursor, start), replacement)
    cursor = start + value.length
  }
  parts.push(html.slice(cursor))
  return parts.join('')
}

export function compactPage(html, images) {
  const bySource = new Map()
  if (html.includes(prefix)) bySource.set(winterSky(), marker)
  if (images) for (const [key, uri] of images) bySource.set(uri, '{{' + key + '}}')
  if (!bySource.size) return html
  const edits = []
  for (const slot of imageSources(html)) {
    const replacement = bySource.get(slot.value)
    if (replacement) edits.push({ ...slot, replacement })
  }
  return substitute(html, edits)
}

export function materializePage(html, images) {
  let bytes = Buffer.byteLength(html)
  if (bytes > MAX_HTML) return { error: '未写入。请将 HTML 精简到 256 KiB 以内。' }
  let remaining = html.match(/\{\{\s*image-/gi)?.length ?? 0
  if (!remaining && !html.includes(marker)) return { html, bytes }
  const edits = []
  const validated = new Set()
  let bundled = false
  for (const slot of imageSources(html)) {
    let replacement
    if (slot.value === marker) {
      if (bundled) return { error: '未写入。每个页面最多使用一次内置插画。' }
      bundled = true
      replacement = winterSky()
    } else {
      const key = /^\{\{(image-[1-9]\d*)\}\}$/.exec(slot.value)?.[1]
      if (!key) continue
      replacement = images?.get(key)
      if (!validated.has(key) && !webp.test(replacement))
        return { error: '未写入。没有这张图片，请使用生图工具返回的占位符或移除引用。' }
      validated.add(key)
      remaining--
    }
    // Markers and validated data URLs are ASCII. Check every occurrence before
    // allocating the expanded file, including repeated uses of the same image.
    bytes += replacement.length - slot.value.length
    edits.push({ ...slot, replacement })
  }
  if (remaining)
    return {
      error:
        '未写入。图片占位符只能单独作为 HTML <img src="{{image-1}}"> 的 src 值，不能放在 CSS、脚本或文字中。',
    }
  if (bytes > MAX_HTML) return { error: '未写入。内联图片后超过 256 KiB，请精简网页或移除图片。' }
  return { html: substitute(html, edits), bytes, ...(bundled ? { illustration } : {}) }
}
