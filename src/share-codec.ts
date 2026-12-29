// #app=1.<unpadded base64url(gzip(UTF-8 HTML))>. Anyone with this link can
// recover the source. Never pass project data or user storage to this codec.
const prefix = 'app=1.'
const maxPage = 256 * 1024
// Allow gzip framing and block overhead even for incompressible input.
const maxPayload = Math.ceil(((maxPage + 4096) * 4) / 3)
const invalid = '作品链接已损坏或不完整，请重新复制完整链接。'
const oversized = '网页源码超过 256 KiB，请精简后再发布。'
const unsupported = '当前浏览器不支持网页快照，请使用新版浏览器。'

function base64url(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export async function encodePage(html: string): Promise<string> {
  if (typeof html !== 'string' || !html.trim()) throw Error('请先生成网页再发布。')
  if (html.length > maxPage) throw Error(oversized)
  const bytes = new TextEncoder().encode(html)
  if (bytes.length > maxPage) throw Error(oversized)
  // TextEncoder would silently replace an unpaired surrogate.
  if (new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) !== html)
    throw Error('网页源码包含无效字符，请修正后再发布。')
  if (typeof CompressionStream === 'undefined') throw Error(unsupported)
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
    const payload = base64url(new Uint8Array(await new Response(stream).arrayBuffer()))
    if (payload.length > maxPayload) throw Error()
    return prefix + payload
  } catch {
    throw Error('网页压缩失败，请重试或导出 HTML。')
  }
}

async function inflate(bytes: Uint8Array<ArrayBuffer>) {
  // Reject impossible sizes before inflating. ISIZE is untrusted, so also
  // enforce the limit on actual output and read to EOF for gzip CRC checks.
  const size = new DataView(bytes.buffer).getUint32(bytes.length - 4, true)
  if (size === 0 || size > maxPage) throw Error()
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
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(output)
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
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    if (base64url(bytes) !== payload) throw Error()
    const html = await inflate(bytes)
    if (!html.trim()) throw Error()
    return html
  } catch {
    throw Error(invalid)
  }
}
