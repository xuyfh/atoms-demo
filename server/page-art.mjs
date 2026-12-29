import { readFileSync } from 'node:fs'
import { parse } from 'parse5'
import { MAX_HTML } from './html.mjs'

// No user-provided filenames, URLs or asset lookups. This is the only supported shorthand.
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

// Use the parser to identify real img src attributes, then splice only their raw
// value. Serializing the whole document would invalidate exact edit ranges.
function* slots(html, value) {
  const nodes = [parse(html, { sourceCodeLocationInfo: true })]
  while (nodes.length) {
    const node = nodes.pop()
    if (node.childNodes) for (const child of node.childNodes) nodes.push(child)
    if (node.tagName !== 'img' || node.attrs.find((a) => a.name === 'src')?.value !== value) continue
    const attr = node.sourceCodeLocation?.attrs?.src
    if (!attr) continue
    const position = html.indexOf(value, attr.startOffset)
    if (position >= 0 && position + value.length <= attr.endOffset) yield position
  }
}

export function compactPage(html) {
  if (!html.includes(prefix)) return html
  const uri = winterSky()
  if (!html.includes(uri)) return html
  // Two full copies cannot fit in a saved page.
  for (const index of slots(html, uri)) return html.slice(0, index) + marker + html.slice(index + uri.length)
  return html
}

export function materializePage(html) {
  const bytes = Buffer.byteLength(html)
  if (bytes > MAX_HTML) return { error: '未写入。请将 HTML 精简到 256 KiB 以内。' }
  if (!html.includes(marker)) return { html, bytes }
  let index
  for (const offset of slots(html, marker)) {
    if (index !== undefined) return { error: '未写入。每个页面最多使用一次内置插画。' }
    index = offset
  }
  if (index === undefined) return { html, bytes }
  const uri = winterSky()
  const total = bytes - marker.length + uri.length
  if (total > MAX_HTML) return { error: '未写入。内联插画后超过 256 KiB，请精简网页或移除图片。' }
  return { html: html.slice(0, index) + uri + html.slice(index + marker.length), bytes: total, illustration }
}
