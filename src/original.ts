import { MAX_HTML } from './limits.mjs'

type Original = { url: string; width: number; height: number; sha256: string }
export type PreviewUpgrade = Original & { src: string }

// Only the host knows the trusted asset URL. Frames cannot choose a resource,
// follow a redirect, or fetch anything themselves.
export async function originalScene(
  { url, sha256, width, height }: Original,
  signal: AbortSignal,
  progress?: (received: number) => void,
) {
  const path = new URL(url, location.href)
  if (
    path.origin !== location.origin ||
    path.protocol !== location.protocol ||
    !/\.png$/i.test(path.pathname)
  )
    throw Error()
  const response = await fetch(path, {
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    signal,
  })
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_HTML) {
    await response.body?.cancel()
    throw Error()
  }
  let received = 0
  const stream = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength
        if (received > MAX_HTML) throw Error()
        progress?.(received)
        controller.enqueue(chunk)
      },
    }),
  )
  const bytes = await new Response(stream).arrayBuffer()
  const header = new DataView(bytes)
  if (header.getUint32(0) !== 0x89504e47 || header.getUint32(16) !== width || header.getUint32(20) !== height)
    throw Error()
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const digest = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (digest !== sha256.toLowerCase()) throw Error()
  return bytes
}
