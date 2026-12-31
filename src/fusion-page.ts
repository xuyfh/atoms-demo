import js from 'virtual:forma-fusion'
import type { Options } from './model'

export function fusionPage({ variant, title, dark, accent, square, scale }: Options) {
  const settings = JSON.stringify({ variant, title, dark, accent, square, scale }).replaceAll('<', '\\u003c')
  const name = (title?.trim() || '极光合数').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  return (
    '<!doctype html><html lang="zh-CN" data-forma-fusion><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    name +
    ' · 2048</title>' +
    '</head><body><div id="root"></div><script type="application/json" id="options">' +
    settings +
    '</script><script>' +
    js +
    '</script></body></html>'
  )
}
