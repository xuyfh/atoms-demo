export const MAX_HTML = 256 * 1024

// Shared quality checks for generated single-file pages. The browser sandbox
// remains responsible for isolation. These checks do not sanitize HTML.
export function* inlineScripts(html) {
  for (const [, attrs, code] of html.matchAll(/<script\b([^<>]*)>([\s\S]*?)(?:<\/script\s*>|$)/gi)) {
    if (/\s(?:src\s*=|type\s*=\s*["']?application\/(?:ld\+)?json)/i.test(attrs)) continue
    if (code.trim()) yield code
  }
}
