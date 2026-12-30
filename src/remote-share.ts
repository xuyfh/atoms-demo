import { MAX_HTML } from './limits.mjs'
import { gzipHtml, inflateHtml } from './share-codec'

// Only the encrypted bytes are stored remotely. The fresh, per-upload key
// travels in the URL fragment; no URL sent to either server contains it.
const prefix = 'cloud=1.'
const repository = 'https://raw.githubusercontent.com/xuyfh/atoms-demo/'
const invalid = '分享链接无效，请重新复制完整链接。'
const unavailable = '暂时无法读取已发布的作品，请稍后刷新重试。'
const unsupported = '加密分享需要安全连接，请使用 HTTPS 或本机工作台。'
const ivBytes = 12
const tagBytes = 16
const maxPacket = MAX_HTML + 65536 // gzip overhead, IV and authentication tag
type Receipt = { commit: string; id: string }

function receipt(value: unknown): Receipt {
  const { commit, id } = (value ?? {}) as Partial<Receipt>
  if (
    typeof commit !== 'string' ||
    !/^[0-9a-f]{40}$/.test(commit) ||
    typeof id !== 'string' ||
    !/^[0-9a-f]{32}$/.test(id)
  )
    throw Error('发布服务未返回有效的作品编号，请重试。')
  return { commit, id }
}

function keyText(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=$/, '')
}

function keyBytes(key: string) {
  if (typeof key !== 'string' || !/^[\w-]{43}$/.test(key)) throw Error(invalid)
  const binary = atob(key.replaceAll('-', '+').replaceAll('_', '/') + '=')
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
  if (keyText(bytes) !== key) throw Error(invalid)
  return bytes
}

export function shareFragment(key: string, value: Receipt) {
  keyBytes(key)
  const { commit, id } = receipt(value)
  return prefix + commit + '.' + id + '.' + key
}

export async function encryptShare(html: string) {
  if (!globalThis.crypto?.subtle) throw Error(unsupported)
  const compressed = await gzipHtml(html)
  const key = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(ivBytes))
  const secret = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt'])
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, secret, compressed)
  const bytes = new Uint8Array(ivBytes + sealed.byteLength)
  bytes.set(iv)
  bytes.set(new Uint8Array(sealed), ivBytes)
  return { bytes, key: keyText(key) }
}

export function checkedPacket(bytes: unknown): Uint8Array<ArrayBuffer> {
  if (
    !(bytes instanceof Uint8Array) ||
    !(bytes.buffer instanceof ArrayBuffer) ||
    bytes.length !== bytes.buffer.byteLength ||
    bytes.length <= ivBytes + tagBytes ||
    bytes.length > maxPacket
  )
    throw Error('作品数据无效，请检查文件大小并重试。')
  return new Uint8Array(bytes.buffer)
}

export async function uploadCiphertext(
  bytes: Uint8Array<ArrayBuffer>,
  signal?: AbortSignal,
): Promise<Receipt> {
  const response = await fetch('/api/share', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: checkedPacket(bytes),
    signal,
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  }).catch(() => null)
  if (!response || !response.ok) {
    await response?.body?.cancel().catch(() => {})
    if (response?.status === 429) throw Error('另一个作品正在发布，请稍后重试。')
    if (response?.status === 503 || response?.status === 502)
      throw Error('未能保存作品，请检查本机 GitHub CLI 登录和仓库写入权限。')
    if (response?.status === 504) throw Error('发布超时，请检查网络后重试。')
    throw Error('发布服务不可用，请检查本机工作台是否已启动。')
  }
  return receipt(await response.json().catch(() => null))
}

export async function uploadShare(html: string, signal?: AbortSignal): Promise<string> {
  const { bytes, key } = await encryptShare(html)
  signal?.throwIfAborted()
  return shareFragment(key, await uploadCiphertext(bytes, signal))
}

async function download({ commit, id }: Receipt) {
  const path = repository + commit + '/objects/' + id + '.bin'
  // A just-published commit may not be visible on the asset CDN yet.
  for (const delay of [0, 500, 1200, 2500]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    const deadline = AbortSignal.timeout(90000)
    const response = await fetch(delay ? path + '?retry=' + delay : path, {
      signal: deadline,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
    }).catch(() => null)
    if (deadline.aborted) throw Error(unavailable)
    if (!response) continue
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxPacket) {
      await response.body?.cancel().catch(() => {})
      if (response.status === 404 || response.status >= 500) continue
      throw Error(unavailable)
    }
    // Content-Length can be missing or refer to the compressed wire size.
    const reader = response.body.getReader()
    const data = new Uint8Array(maxPacket)
    let size = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (size + value.length > maxPacket) throw Error(unavailable)
        data.set(value, size)
        size += value.length
      }
      if (size <= ivBytes + tagBytes) throw Error(unavailable)
      return data.subarray(0, size)
    } catch {
      throw Error(unavailable)
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
  }
  throw Error(unavailable)
}

export async function loadShare(fragment: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw Error(unsupported)
  if (typeof DecompressionStream === 'undefined') throw Error('当前浏览器不支持网页快照，请使用新版浏览器。')
  const match =
    typeof fragment === 'string' && /^cloud=1\.([0-9a-f]{40})\.([0-9a-f]{32})\.([\w-]{43})$/.exec(fragment)
  if (!match) throw Error(invalid)
  const key = keyBytes(match[3])
  const packet = await download({ commit: match[1], id: match[2] })
  try {
    const secret = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt'])
    const iv = packet.subarray(0, ivBytes)
    const compressed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, secret, packet.subarray(ivBytes))
    return await inflateHtml(new Uint8Array(compressed))
  } catch {
    throw Error('无法验证作品内容，请确认分享链接完整。')
  }
}
