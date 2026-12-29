import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'

export const featured = [
  {
    id: 'orbit',
    name: '星际漫游',
    accent: '#9eabff',
    paper: '#101528',
    tags: '科技 夜空 蓝色 深色',
    title: 'Beyond the stars.',
  },
  {
    id: 'ridge',
    name: '山野清风',
    accent: '#225c4f',
    paper: '#e6f2ed',
    tags: '自然 旅行 绿色 浅色',
    title: 'The great outdoors',
  },
  {
    id: 'roast',
    name: '焦糖拿铁',
    accent: '#963f21',
    paper: '#f9efde',
    tags: '咖啡 暖色 复古 棕色 浅色',
    title: 'Slow mornings',
  },
  {
    id: 'press',
    name: '纸上时光',
    accent: '#26304b',
    paper: '#f8f8f5',
    tags: '极简 阅读 黑白 报刊 浅色',
    title: 'The Sunday Edit',
  },
  {
    id: 'bloom',
    name: '春日花园',
    accent: '#b21755',
    paper: '#ffedf4',
    tags: '花卉 粉色 浅色',
    title: 'In full bloom.',
  },
  {
    id: 'pulse',
    name: '霓虹律动',
    accent: '#cbf657',
    paper: '#171c19',
    tags: '运动 荧光 绿色 深色',
    title: 'New frequency',
  },
] as const

export type Theme = {
  id: (typeof featured)[number]['id'] | 'custom'
  name: string
  accent: string
  paper: string
}
export function customTheme({ accent, paper }: Pick<Theme, 'accent' | 'paper'>): Theme {
  return { id: 'custom', name: '自定义主题', accent, paper }
}

function rgb(hex: string) {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))
}
function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((n) => {
    const v = n / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function mix(from: string, to: string, fraction: number) {
  const target = rgb(to)
  return (
    '#' +
    rgb(from)
      .map((n, i) =>
        Math.round(n + (target[i] - n) * fraction)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

// Keep the exact chosen fills. Bring text towards black or white until it has sufficient contrast.
function readable(color: string, background: string) {
  const l = luminance(background) + 0.05
  const end = l > Math.sqrt(0.05 * 1.05) ? '#000000' : '#ffffff'
  for (let step = 0; step < 20; step++) {
    const value = mix(color, end, step / 20)
    const ratio = (luminance(value) + 0.05) / l
    if (Math.max(ratio, 1 / ratio) >= 4.5) return value
  }
  return end
}
export function palette({ accent, paper }: Theme) {
  const dark = luminance(paper) < 0.179
  const ink = readable(mix(accent, dark ? '#ffffff' : '#000000', 0.78), paper)
  return {
    dark,
    ink,
    onAccent: readable(luminance(accent) < 0.179 ? '#ffffff' : '#111111', accent),
    muted: readable(mix(paper, ink, 0.59), paper),
    strong: readable(accent, paper),
    soft: mix(paper, ink, 0.06),
    edge: mix(paper, ink, 0.18),
  }
}

function readTheme(value: string) {
  const match = value.match(/^([a-z]+) (#[a-fA-F0-9]{6}) (#[a-fA-F0-9]{6})$/)
  if (!match) return
  const [, id, accent, paper] = match
  if (id === 'custom') return customTheme({ accent, paper })
  return featured.find((entry) => entry.id === id)
}

function sheet(styles: string, theme: Theme, plain: boolean) {
  const { accent, paper } = theme
  const { dark, ink, muted, strong, soft, edge, onAccent } = palette(theme)
  const coffee = styles.includes('--orange:') && styles.includes('.art-side')
  const tokens = styles.includes('--paper:') && styles.includes('--ink:') && styles.includes('--on-accent:')
  const base = `:root{accent-color:${accent}}::selection{background:${accent};color:${onAccent}}`

  if (!coffee && !tokens) {
    // Only replace complete foreground/background pairs expressed as literal color tokens.
    // Some sites keep HSL channels, lengths or gradients in similarly named properties.
    const colors = new Set(
      Array.from(
        styles.matchAll(/--([a-z-]+)\s*:\s*#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\s*(?=[;}])/g),
        (m) => m[1],
      ),
    )
    const has = (...names: string[]) => names.some((name) => colors.has(name))
    const surfaces = ['bg', 'background', 'paper']
    const foreground = ['text', 'fg', 'foreground', 'ink']
    const values: string[] = []
    function paint(names: string[], color: string) {
      for (const name of names) if (colors.has(name)) values.push(`--${name}:${color}`)
    }
    if (has(...surfaces) && has(...foreground)) {
      paint(surfaces, paper)
      paint(foreground, ink)
      paint(['surface', 'card', 'panel', 'soft'], soft)
      paint(['muted', 'sub', 'subtle'], muted)
      paint(['line', 'border', 'edge'], edge)
    }
    for (const name of ['accent', 'primary']) {
      const labels = ['on-' + name, name + '-foreground']
      if (has(name) && has(...labels)) {
        paint([name], accent)
        paint(labels, onAccent)
      }
    }
    // Unstyled HTML can adopt the full palette. Otherwise, respect existing surfaces and images.
    const defaults = plain
      ? `body{background-color:${paper};color:${ink}}button{background-color:${accent};color:${onAccent};border-color:${accent}}`
      : ''
    return (
      base +
      defaults +
      `
:root:root{${values.join(';')}}
:root :is(button.primary,button.cta,button[type=submit],input[type=submit],a.primary,a.cta){background:${accent}!important;color:${onAccent}!important;border-color:${accent}!important}
:root :focus-visible{outline-color:${accent}}
:root :where(h1,h2){font-family:${['roast', 'ridge', 'press', 'bloom'].includes(theme.id) ? 'Georgia,"Songti SC",serif' : 'system-ui,sans-serif'}}
:root :where(button,a[href]){text-decoration-color:${accent}}
` +
      (plain || values.length || /(?:html|:root)\s*::?after/i.test(styles)
        ? ''
        : `:root::after{content:"";position:fixed;inset:0;pointer-events:none;mix-blend-mode:color;z-index:1;background:linear-gradient(130deg,${accent}1a,${paper}14)}`)
    )
  }

  return (
    base +
    `
:root:root{color-scheme:${dark ? 'dark' : 'light'};--accent:${accent};--on-accent:${onAccent};--paper:${paper};--ink:${ink};--muted:${muted};--sub:${muted};--strong:${strong};--line:${edge};--edge:${edge};--soft:${soft};--bg:${soft};--tint:${soft};--tone:${soft};--orange:${strong};--white:${paper}}
#tabs .day[aria-pressed=true]{color:${strong}}
` +
    (coffee
      ? `
:root :is(.control,.result,.recipe,.delete:hover){background:var(--paper)}
:root .control:not(.invalid,:focus-within){border-color:var(--line)}
:root .quick button.active{background:var(--soft);border-color:var(--orange)}
:root .primary,:root .primary:hover{background:var(--accent);color:var(--on-accent)}
:root .brand svg{background:#f8f4e9;border-radius:50%}
:root .toast button{color:var(--white);text-decoration:underline}`
      : '')
  )
}
function elements(node?: Tree.ParentNode) {
  return node?.childNodes.filter((child): child is Tree.Element => 'tagName' in child) ?? []
}

// Splice just our own style in the original source. Avoid reserializing scripts, whitespace,
// comments or unrelated attributes, even when an author script contains HTML snippets.
export function themeSource(html: string) {
  const doc = parse(html, { sourceCodeLocationInfo: true })
  const root = elements(doc).find((el) => el.tagName === 'html')
  const head = elements(root).find((el) => el.tagName === 'head')
  const body = elements(root).find((el) => el.tagName === 'body')
  const styles = elements(head).filter((el) => el.tagName === 'style')
  let saved: Theme | undefined
  const owned = styles.find((style) => {
    const marker = style.attrs.find((attr) => attr.name === 'data-forma-theme')
    if (marker && style.sourceCodeLocation?.endTag) saved = readTheme(marker.value)
    return !!saved
  })
  const author = styles
    .filter((node) => node !== owned)
    .map((node) => node.childNodes.map((text) => ('value' in text ? text.value : '')).join(''))
    .join('\n')
  const start =
    owned?.sourceCodeLocation?.startOffset ??
    head?.sourceCodeLocation?.endTag?.startOffset ??
    body?.sourceCodeLocation?.startTag?.startOffset ??
    head?.childNodes.at(-1)?.sourceCodeLocation?.endOffset ??
    head?.sourceCodeLocation?.startTag?.endOffset ??
    root?.sourceCodeLocation?.startTag?.endOffset ??
    doc.childNodes.find((node) => node.nodeName === '#documentType')?.sourceCodeLocation?.endOffset ??
    0
  const before = html.slice(0, start)
  const after = html.slice(owned?.sourceCodeLocation?.endOffset ?? start)
  const plain = !author.trim() && !/\sstyle\s*=|<link\b|<style\b/i.test(before + after)
  return {
    saved,
    render(theme: Theme | null) {
      const tag = theme
        ? `<style data-forma-theme="${theme.id} ${theme.accent} ${theme.paper}">${sheet(author, theme, plain)}</style>`
        : ''
      return before + tag + after
    },
  }
}
