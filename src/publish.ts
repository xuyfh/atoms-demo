import { decodePage, encodePage, LinkTooLong } from './share-codec'
import { MAX_HTML } from './limits.mjs'
import { loadOriginal, packScene, unpackScene, sceneFor } from './scenes'

const preset = 'sample=1.'
const preview = 'preview=1.'
const previewType = 'text/plain;charset=utf-8'
const publicViewer = 'https://xuyfh.github.io/atoms-demo/view.html'
const viewer = () => new URL('./view.html', location.href)

export function publicationUrl(fragment: string) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const url = local && !fragment.startsWith('app=1.') ? new URL(publicViewer) : viewer()
  url.hash = fragment
  return url.href
}

async function publicationHtml(fragment: string) {
  if (fragment.startsWith('cloud=1.')) return (await import('./remote-share')).loadShare(fragment)
  if (fragment.startsWith('scene=1.')) return unpackScene(fragment)
  if (!fragment.startsWith(preset)) return decodePage(fragment)
  const key = fragment.slice(preset.length)
  return sceneFor(key) ? (await loadOriginal(key)).html : (await import('./catalog')).presetPage(key)
}

export async function publish(html: string) {
  const overhead = Math.max(publicationUrl('').length, viewer().href.length)
  let fragment = await packScene(html, overhead)
  if (!fragment) {
    const key = await (await import('./catalog')).presetFor(html)
    fragment = key ? preset + key : await encodePage(html, overhead)
  }
  if ((await publicationHtml(fragment)) !== html) throw Error('无法验证发布内容，请重试。')
  return fragment
}

// Large custom previews stay in the source tab's object URL store. The blob
// itself is plain text; the viewer executes it only inside the normal sandbox.
export async function showPreview(tab: Window, html: string, backend?: string) {
  const url = viewer()
  try {
    url.hash = backend ? 'app=1.' + backend : await publish(html)
  } catch (err) {
    if (!(err instanceof LinkTooLong)) throw err
    const objectUrl = URL.createObjectURL(new Blob([html], { type: previewType }))
    url.hash = preview + objectUrl.slice(objectUrl.lastIndexOf('/') + 1)
    const timer = window.setInterval(() => {
      if (!tab.closed) return
      clearInterval(timer)
      URL.revokeObjectURL(objectUrl)
    }, 1000)
  }
  tab.location.replace(url.href)
}

export async function viewerContent(fragment: string) {
  if (!fragment.startsWith(preview)) return { html: await publicationHtml(fragment), local: false }
  const token = fragment.slice(preview.length)
  const expired = '本机预览已失效，请从原工作台重新打开。'
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(token)) throw Error(expired)
  const response = await fetch('blob:' + location.origin + '/' + token).catch(() => null)
  if (!response?.ok) throw Error(expired)
  const blob = await response.blob()
  if (blob.type !== previewType || !blob.size || blob.size > MAX_HTML) throw Error(expired)
  const html = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await blob.arrayBuffer())
  return { html, local: true }
}
