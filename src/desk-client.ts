import { deskBrief } from './desk-brief.mjs'
import type { AppFile, Variant } from './model'
import { startStep, type Report } from './runs'

export const deskModel = 'Codex · 远程演示'
export type GuestAccess = { invited: boolean; expiresAt?: number }
export type DeskRequest = { prompt: string; previous?: string }
export function deskRequest(text: string, previous?: AppFile): DeskRequest | { error: string } {
  if (previous && !previous.desk)
    return { error: '只能继续修改本次远程演示生成的原版网页。请新建项目或切回演示生成的版本。' }
  try {
    return { prompt: deskBrief(text, !!previous), previous: previous?.html }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '无法识别演示需求。' }
  }
}

const unavailable = '暂时无法连接远程演示，请稍后重试。'
const malformed = '远程演示返回的数据不完整，请稍后重试。'
type Action = 'redeem' | 'status' | 'submit' | 'read' | 'ack' | 'cancel'
async function post(action: Action, body: object, signal = AbortSignal.timeout(8000)) {
  const response = await fetch('./api/desk/' + action, {
    method: 'POST',
    mode: 'same-origin',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'strict-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: action === 'cancel' || action === 'ack',
    signal,
  })
  const result: unknown = await response.json().catch(() => null)
  signal.throwIfAborted()
  const data = result && typeof result === 'object' ? (result as Record<string, unknown>) : undefined
  if (typeof data?.error === 'string' && data.error) throw Error(data.error)
  if (!response.ok) throw Error(unavailable)
  if (!data) throw Error(malformed)
  return data
}

export async function connectDesk(
  token?: string,
): Promise<{ guest?: GuestAccess; guestUnavailable?: string }> {
  try {
    if (token !== undefined) {
      if (!token) throw Error('演示邀请不完整，请使用主理人发来的专属链接。')
      await post('redeem', { token })
    }
    const status = await post('status', {})
    if (status.active === false)
      return { guestUnavailable: '远程演示仅限受邀访客。请使用专属邀请链接，或直接体验本地引擎。' }
    if (status.active !== true || typeof status.online !== 'boolean') throw Error(malformed)
    if (!status.online) return { guestUnavailable: '已授权，主理人的 Mac 暂时离线。可先使用本地引擎。' }
    const expiresAt = typeof status.expiresAt === 'number' ? status.expiresAt : undefined
    return { guest: { invited: token !== undefined, expiresAt } }
  } catch (error) {
    return {
      guestUnavailable: error instanceof Error && error.name === 'Error' ? error.message : unavailable,
    }
  }
}

function waitForPoll(signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, 1500)
    function abort() {
      window.clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

const phases = {
  queued: ['session', '等待主理人的 Mac 接收任务'],
  reading: ['read', '读取演示任务'],
  writing: ['generate', 'Codex 正在编写网页'],
  checking: ['check', '检查生成结果'],
} as const

export async function generateDesk(
  request: DeskRequest,
  variant: Variant,
  onRemaining: (count: number) => void,
  signal: AbortSignal,
  report: Report,
) {
  signal.throwIfAborted()
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(260_000)])
  let finish = startStep(report, 'session', '提交远程演示任务', request.prompt)
  // Keep the short submission alive until its ID arrives, including a stop that
  // races acceptance. A stopped run must still cancel the accepted task by ID.
  const { id, remaining } = await post('submit', { ...request, variant })
  if (typeof id !== 'string' || !id) throw Error(malformed)
  if (typeof remaining === 'number' && Number.isSafeInteger(remaining) && remaining >= 0)
    onRemaining(remaining)
  let lastPhase: string | undefined
  try {
    while (true) {
      await waitForPoll(deadline)
      const { phase, html } = await post('read', { id }, deadline)
      if (phase === 'done') {
        if (typeof html !== 'string' || !html) throw Error(malformed)
        finish()
        void post('ack', { id }).catch(() => {})
        return html
      }
      if (phase === 'failed') throw Error('远程生成失败，请稍后重试。')
      if (phase === 'cancelled') throw Error('远程任务已取消。')
      if (typeof phase !== 'string' || !Object.hasOwn(phases, phase)) throw Error(malformed)
      if (lastPhase !== phase) {
        finish()
        const [kind, title] = phases[phase as keyof typeof phases]
        finish = startStep(report, kind, title)
        lastPhase = phase
      }
    }
  } catch (error) {
    void post('cancel', { id }).catch(() => {})
    throw error
  }
}
