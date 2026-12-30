import { checkedPacket, encryptShare, shareFragment, uploadCiphertext, uploadShare } from './remote-share'
import { config } from './engine'

const local = 'http://127.0.0.1:4173'
const studio = 'https://xuyfh.github.io'
const setup = '请启动本机 Codex 工作台（127.0.0.1:4173）并登录 GitHub CLI，再重试或导出 HTML。'
const expired = '发布请求已失效，请回到在线工作台重新发起。'
const source = 'forma-share-v1'

export type ShareMode = 'local' | 'bridge'
export function shareMode(): ShareMode | undefined {
  if (window !== window.top) return
  if (location.origin === local) return 'local'
  if (location.origin === studio && ['/atoms-demo/', '/atoms-demo/index.html'].includes(location.pathname))
    return 'bridge'
}

async function requireLocal() {
  if (shareMode() !== 'local' || !(await config()).codex) throw Error(setup)
}

// Called synchronously from a user click. Open the trusted destination before
// the first await, then send only ciphertext after the popup proves it is ready.
export async function publishLarge(html: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const mode = shareMode()
  if (mode === 'local') {
    await requireLocal()
    signal.throwIfAborted()
    return uploadShare(html, signal)
  }
  if (mode !== 'bridge') throw Error(setup)
  const nonce = crypto.randomUUID()
  const popup = window.open(local + '/?share-receiver=1#' + nonce, '_blank')
  if (!popup) throw Error('请允许此站打开本机发布确认页，再重试。')

  return new Promise<string>((resolve, reject) => {
    let phase: 'waiting' | 'sealing' | 'sent' = 'waiting'
    let finished = false
    let key = ''
    let timer = window.setTimeout(() => stop(setup), 15000)
    const watch = window.setInterval(() => {
      if (popup.closed) stop('已关闭本机确认页。')
    }, 500)
    function clean() {
      finished = true
      window.clearInterval(watch)
      window.clearTimeout(timer)
      window.removeEventListener('message', receive)
      signal.removeEventListener('abort', cancel)
      if (!popup?.closed) popup?.postMessage({ source, nonce, type: 'dismiss' }, local)
    }
    function stop(reason: string) {
      clean()
      reject(Error(reason))
    }
    function cancel() {
      stop('已取消发布。')
    }
    async function receive(event: MessageEvent) {
      if (
        event.origin !== local ||
        event.source !== popup ||
        event.data?.source !== source ||
        event.data.nonce !== nonce
      )
        return
      const { type, receipt } = event.data
      if (type === 'unavailable') return stop(setup)
      if (type === 'cancelled') return cancel()
      if (type === 'failed')
        return stop('加密发布失败，请检查本机 GitHub CLI 登录、仓库写入权限与网络后重试。')
      try {
        if (type === 'ready' && phase === 'waiting') {
          phase = 'sealing'
          const packet = await encryptShare(html)
          if (finished) return
          if (popup?.closed) return cancel()
          window.clearTimeout(timer)
          timer = window.setTimeout(() => stop(expired), 10 * 60 * 1000)
          key = packet.key
          phase = 'sent'
          popup?.postMessage({ source, nonce, type: 'packet', bytes: packet.bytes }, local, [
            packet.bytes.buffer,
          ])
        } else if (type === 'published' && phase === 'sent') {
          const fragment = shareFragment(key, receipt)
          clean()
          resolve(fragment)
        }
      } catch {
        stop('加密发布未能完成，请重试。')
      }
    }
    window.addEventListener('message', receive)
    signal.addEventListener('abort', cancel, { once: true })
  })
}

export interface PendingShare {
  size: number
  approve: () => Promise<void>
  decline: () => void
}

export async function receiveShare(): Promise<PendingShare> {
  const sender: Window | null = window.opener
  window.opener = null
  const nonce = location.hash.slice(1)
  if (
    !sender ||
    shareMode() !== 'local' ||
    location.pathname !== '/' ||
    location.search !== '?share-receiver=1' ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(nonce)
  )
    throw Error(expired)
  history.replaceState(null, '', location.pathname + location.search)
  const send = (type: string, receipt?: unknown) =>
    sender.postMessage({ source, nonce, type, receipt }, studio)
  const trusted = (event: MessageEvent) =>
    event.origin === studio &&
    event.source === sender &&
    event.data?.source === source &&
    event.data.nonce === nonce
  // The detached opener cannot close this window. Wait until it acknowledges the receipt.
  window.addEventListener('message', (event) => {
    if (trusted(event) && event.data.type === 'dismiss') window.close()
  })
  try {
    await requireLocal()
  } catch {
    send('unavailable')
    throw Error(setup)
  }
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', receive)
      reject(Error(expired))
    }, 30000)
    function receive(event: MessageEvent) {
      if (!trusted(event) || event.data.type !== 'packet') return
      window.removeEventListener('message', receive)
      window.clearTimeout(timer)
      let packet
      try {
        packet = checkedPacket(event.data.bytes)
      } catch {
        send('failed')
        return reject(Error(expired))
      }
      let consumed = false
      resolve({
        size: packet.length,
        decline() {
          if (consumed) return
          consumed = true
          send('cancelled')
        },
        async approve() {
          if (consumed || sender?.closed) throw Error(expired)
          consumed = true
          try {
            send('published', await uploadCiphertext(packet))
          } catch (error) {
            send('failed')
            throw error
          }
        },
      })
    }
    window.addEventListener('message', receive)
    send('ready')
  })
}
