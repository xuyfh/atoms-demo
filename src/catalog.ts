import { ideas, kinds } from './model'
import { recipe } from './recipes'
import { travel } from './travel'
import teamPage from './examples/team-page.html?raw'
import first from './examples/coffee-v1.html?raw'
import second from './examples/coffee-v2.html?raw'
import third from './examples/coffee-v3.html?raw'

// An alias is safe only when the entire HTML matches a built-in page.
// No prompt, project options or stored preview state are part of the link.
const examples = new Map<string, () => string>([
  ['coffee-1', () => first],
  ['coffee-2', () => second],
  ['coffee-3', () => third],
  ['team-1', () => teamPage],
])
for (const kind of kinds) {
  if (kind === 'fusion') continue
  for (const variant of ['A', 'B'] as const) {
    const opts = { variant, prompt: ideas[kind] }
    examples.set(kind + '-' + variant, () => (kind === 'travel' ? travel(opts) : recipe(kind, opts)))
  }
}

export async function presetFor(html: string) {
  if (html.includes('data-forma-fusion')) {
    for (const key of ['fusion-A', 'fusion-B']) if ((await presetPage(key)) === html) return key
  }
  for (const [key, render] of examples) if (render() === html) return key
  const webp = 'data:image/webp;base64,'
  const imageCount = html.match(/data:image\/webp;base64,/g)?.length ?? 0
  if (imageCount === 4) {
    const { unboxPage } = await import('./examples/unbox-page')
    if (html === unboxPage) return 'unbox-1'
    const { panoramaPage } = await import('./examples/panorama-page')
    if (html === panoramaPage) return 'panorama-1'
  }
  if (imageCount === 3) {
    const { layeredPage, reviewedPage } = await import('./examples/layered-page')
    if (html === layeredPage) return 'layers-1'
    if (html === reviewedPage) return 'layers-2'
  }
  if (html.includes('圣诞惊喜礼盒') && html.includes(webp)) {
    const { snowPage } = await import('./examples/snow-page')
    if (html === snowPage) return 'snow-1'
  }
  if (html.includes('圣诞')) {
    const { winterPages } = await import('./examples/winter-pages')
    return Object.entries(winterPages).find(([, page]) => page === html)?.[0]
  }
}

export async function presetPage(key: string) {
  if (key === 'fusion-A' || key === 'fusion-B')
    return (await import('./fusion-page')).fusionPage({ variant: key === 'fusion-A' ? 'A' : 'B' })
  if (key === 'panorama-1') return (await import('./examples/panorama-page')).panoramaPage
  if (key === 'unbox-1') return (await import('./examples/unbox-page')).unboxPage
  if (key === 'layers-1') return (await import('./examples/layered-page')).layeredPage
  if (key === 'layers-2') return (await import('./examples/layered-page')).reviewedPage
  if (key === 'snow-1') return (await import('./examples/snow-page')).snowPage
  if (key === 'winter-1' || key === 'winter-2') {
    const { winterPages } = await import('./examples/winter-pages')
    return winterPages[key]
  }
  const render = examples.get(key)
  if (!render) throw Error('找不到这份示例，请确认链接是否完整。')
  return render()
}
