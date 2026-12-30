import { MAX_HTML, PAGE_LIMIT_LABEL } from './limits.mjs'

// #app=1.<unpadded base64url(gzip(UTF-8 HTML))>. Anyone with this link can
// recover the source. Never pass project data or user storage to this codec.
const prefix = 'app=1.'
// Chrome aborts navigation above 2 MiB, counting the entire serialized URL.
// Account for the viewer's origin/path at publication time, before base64.
const maxPayload = 2 * 1024 * 1024 - 1 - prefix.length
const invalid = '作品链接已损坏或不完整，请重新复制完整链接。'
const oversized = '网页源码超过 ' + PAGE_LIMIT_LABEL + '，请精简后再发布。'
const unsupported = '当前浏览器不支持网页快照，请使用新版浏览器。'

export class LinkTooLong extends Error {
  constructor() {
    super('压缩后的作品链接仍超过浏览器可打开的长度，请导出 HTML 文件分享。')
  }
}

function base64url(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export async function encodePage(html: string, viewerLength = 0): Promise<string> {
  const maxGzip = Math.floor(((maxPayload - viewerLength) * 3) / 4)
  return prefix + base64url(await gzipHtml(html, maxGzip))
}

// Shared by self-contained links and encrypted snapshots. Only the former
// need to stop compression when the serialized URL would exceed its limit.
export async function gzipHtml(html: string, maxGzip = Infinity): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof html !== 'string' || !html.trim()) throw Error('请先生成网页再发布。')
  if (html.length > MAX_HTML) throw Error(oversized)
  const bytes = new TextEncoder().encode(html)
  if (bytes.length > MAX_HTML) throw Error(oversized)
  // TextEncoder would silently replace an unpaired surrogate.
  if (new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) !== html)
    throw Error('网页源码包含无效字符，请修正后再发布。')
  if (typeof CompressionStream === 'undefined') throw Error(unsupported)
  const reader = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')).getReader()
  try {
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > maxGzip) throw new LinkTooLong()
      chunks.push(value)
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer())
  } catch (err) {
    if (err instanceof LinkTooLong) throw err
    throw Error('网页压缩失败，请重试或导出 HTML。')
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function inflateHtml(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  // Reject impossible sizes before inflating. ISIZE is untrusted, so also
  // enforce the limit on actual output and read to EOF for gzip CRC checks.
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
    bytes.length - 4,
    true,
  )
  if (size === 0 || size > MAX_HTML) throw Error()
  const output = new Uint8Array(size)
  let offset = 0
  const source = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      // Limit what the native inflater can expand between output checks.
      if (offset === bytes.length) return controller.close()
      const part = bytes.subarray(offset, offset + 1024)
      offset += part.length
      controller.enqueue(part)
    },
  })
  const reader = source.pipeThrough(new DecompressionStream('gzip')).getReader()
  let written = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (written + value.length > size) throw Error()
      output.set(value, written)
      written += value.length
    }
    if (written !== size) throw Error()
    const html = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(output)
    if (!html.trim()) throw Error(invalid)
    return html
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function decodePage(fragment: string): Promise<string> {
  if (
    typeof fragment !== 'string' ||
    !fragment.startsWith(prefix) ||
    fragment.length > prefix.length + maxPayload
  )
    throw Error(invalid)
  const payload = fragment.slice(prefix.length)
  if (payload.length < 27 || payload.length % 4 === 1 || /[^A-Za-z0-9_-]/.test(payload)) throw Error(invalid)
  if (typeof DecompressionStream === 'undefined') throw Error(unsupported)
  try {
    const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    if (base64url(bytes) !== payload) throw Error()
    return await inflateHtml(bytes)
  } catch {
    throw Error(invalid)
  }
}
