// Only accept the two image formats produced by the local renderer. Check
// the payload alphabet in one pass, without decoding or capturing a large URI.
export function imageFormat(src) {
  if (typeof src !== 'string') return
  const header = /^data:image\/(png|webp);base64,/i.exec(src)
  if (!header) return
  const start = header[0].length
  if (src.length === start || (src.length - start) % 4) return
  const padding = src.endsWith('==') ? 2 : src.endsWith('=') ? 1 : 0
  if (/[^a-zA-Z0-9+/]/.test(src.slice(start, src.length - padding))) return
  return header[1].toLowerCase()
}
