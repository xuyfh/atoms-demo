import { parse } from 'acorn'

export { MAX_HTML, PAGE_LIMIT_LABEL } from '../src/limits.mjs'

// Shared quality checks for generated single-file pages. The browser sandbox
// remains responsible for isolation. These checks do not sanitize HTML.
export function* inlineScripts(html) {
  for (const [, attrs, code] of html.matchAll(/<script\b([^<>]*)>([\s\S]*?)(?:<\/script\s*>|$)/gi)) {
    if (/\s(?:src\s*=|type\s*=\s*["']?application\/(?:ld\+)?json)/i.test(attrs)) continue
    if (code.trim()) yield code
  }
}

// A quality check for repair feedback. Only the preview sandbox isolates generated code.
export function pageIssue(html) {
  if (!/^<!doctype\s+html\s*>\s*<html\b/i.test(html) || !/<\/html>$/i.test(html) || !/<body\b/i.test(html)) {
    return '文件结构不完整。请检查开头的 <!doctype html>、紧随的 <html>、明确的 <body> 以及结尾的 </html>。'
  }
  const resources =
    /<(?:script|link|img|source|iframe|video|audio)\b[^<>]*?\s(?:src|href)\s*=\s*["']?([^\s"'>]+)/gi
  for (const [, src] of html.matchAll(resources)) {
    if (!/^(?:data:|#)/i.test(src)) return '发现外部资源，请改用内联样式、脚本和 SVG。'
  }
  if (/@import\s+(?:url\(|["'])|url\(\s*["']?(?:https?:)?\/\//i.test(html)) {
    return '请移除外部 CSS 引用和远程资源。'
  }
  let hasStorage = false
  for (const js of inlineScripts(html)) {
    try {
      parse(js, { ecmaVersion: 'latest', sourceType: 'script' })
    } catch {
      return '内联脚本有语法错误，请检查引号、括号和变量声明。'
    }
    if (js.includes('localStorage') || (js.includes('formaDB') && /\bid=["']forma-backend["']/.test(html)))
      hasStorage = true
  }
  if (!hasStorage) return '需要用内联 JavaScript 实现真实交互，并使用 localStorage 保存和加载数据。'
}
