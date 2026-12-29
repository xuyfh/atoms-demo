import { decodePage, encodePage } from './share-codec'
import { presetFor, presetPage } from './catalog'

const preset = 'sample=1.'
const publicViewer = 'https://xuyfh.github.io/atoms-demo/view.html'

export function publicationUrl(fragment: string) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const url = new URL(local ? publicViewer : './view.html', location.href)
  url.hash = fragment
  return url.href
}

export async function publicationHtml(fragment: string) {
  return fragment.startsWith(preset) ? presetPage(fragment.slice(preset.length)) : decodePage(fragment)
}

export async function publish(html: string) {
  const key = await presetFor(html)
  const fragment = key ? preset + key : await encodePage(html)
  if ((await publicationHtml(fragment)) !== html) throw Error('无法验证发布内容，请重试。')
  return fragment
}
