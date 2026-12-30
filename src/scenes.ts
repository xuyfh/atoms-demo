import scenes, { type Scene } from 'virtual:forma-scenes'
import { originalScene } from './original'
import { decodePage, encodePage } from './share-codec'
import { MAX_HTML } from './limits.mjs'

const invalid = '作品引用的素材不完整，请重新获取链接。'
const prefix = 'scene=1.'
export const sceneFor = (key: string) => scenes.find((scene) => scene.key === key)

export async function digest(text: string) {
  const value = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
function fill(template: string, images: string[]) {
  return template.replace(/\{\{image-(\d+)\}\}/g, (_, n) => images[Number(n) - 1])
}

export async function quickPage(scene: Scene) {
  const { template, poster, sprites } = await scene.layers()
  const { width, height, url, sha256 } = scene
  return {
    html: fill(template, [poster, ...sprites]),
    id: 'shared:' + scene.digest,
    local: false,
    upgrade: { src: poster, url, width, height, sha256 },
  }
}

export type Progress = (fraction: number) => void
async function png(scene: Scene, progress?: Progress) {
  const data = await originalScene(
    scene,
    AbortSignal.timeout(90000),
    progress ? (received) => progress(received / scene.bytes) : undefined,
  )
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error(invalid))
    reader.readAsDataURL(new Blob([data], { type: 'image/png' }))
  })
}

export async function loadOriginal(key: string, progress?: Progress) {
  const scene = sceneFor(key)
  if (!scene) throw Error(invalid)
  const [background, { template, sprites }] = await Promise.all([png(scene, progress), scene.layers()])
  const images = [background, ...sprites]
  const html = fill(template, images)
  if ((await digest(html)) !== scene.digest) throw Error(invalid)
  return { images, html }
}

// Reference only exact, immutable public data URLs. Literal text is kept
// separately so an author can use any HTML, including template delimiters.
const assets = scenes.flatMap((scene) => scene.assets.map((a, index) => ({ ...a, scene, index })))
export async function packScene(html: string, overhead: number) {
  if (html.length > MAX_HTML || !html.includes('data:image/')) return
  const sameSize = scenes.find((s) => s.size === html.length)
  if (sameSize && (await digest(html)) === sameSize.digest) return 'sample=1.' + sameSize.key
  const parts: string[] = []
  let offset = 0
  for (const hit of html.matchAll(/data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+={0,2}/g)) {
    const src = hit[0]
    if (!assets.some((a) => a.length === src.length)) continue
    const hash = await digest(src)
    if (!assets.some((a) => a.digest === hash)) continue
    parts.push(html.slice(offset, hit.index), hash)
    offset = hit.index! + src.length
  }
  if (!offset) return
  parts.push(html.slice(offset))
  const encoded = JSON.stringify(parts)
  if (new TextEncoder().encode(encoded).length > MAX_HTML) return
  const compressed = await encodePage(encoded, overhead + prefix.length - 'app=1.'.length)
  return prefix + compressed.slice('app=1.'.length)
}

export async function unpackScene(fragment: string) {
  let parts: unknown
  try {
    parts = JSON.parse(await decodePage('app=1.' + fragment.slice(prefix.length)))
  } catch {
    throw Error(invalid)
  }
  // Even a highly repetitive link may expand to at most one page.
  const maxRefs = Math.floor(MAX_HTML / Math.min(...assets.map((a) => a.length)))
  if (!Array.isArray(parts) || parts.length < 3 || parts.length % 2 === 0 || parts.length > 2 * maxRefs + 1)
    throw Error(invalid)
  let bytes = 0
  const needed = new Map<string, (typeof assets)[number]>()
  for (const [i, part] of parts.entries()) {
    if (typeof part !== 'string') throw Error(invalid)
    if (i % 2 === 0) bytes += new TextEncoder().encode(part).length
    else {
      const asset = assets.find((a) => a.digest === part)
      if (!asset) throw Error(invalid)
      bytes += asset.length
      needed.set(part, asset)
    }
    if (bytes > MAX_HTML) throw Error(invalid)
  }
  const values = new Map<string, string>()
  await Promise.all(
    Array.from(needed.values(), async ({ scene, index, digest: hash }) => {
      const src = index === 0 ? await png(scene) : (await scene.layers()).sprites[index - 1]
      if ((await digest(src)) !== hash) throw Error(invalid)
      values.set(hash, src)
    }),
  )
  return parts.map((part, i) => (i % 2 ? values.get(part) : part)).join('')
}
