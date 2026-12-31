import { deskBrief } from './desk-brief.mjs'
import { validBackend } from './app-backend'
import { MAX_DESK_PROMPT, PART_BYTES, TEAM_JOB_MS, validDeskPrompt } from './desk-protocol.mjs'
import { digest } from './digest'
import { MAX_HTML } from './limits.mjs'
import { imageFormat } from './inline-image.mjs'
import type { AppFile, Step, Variant } from './model'
import { parseStep, startStep, type Report } from './runs'
import type { Actor } from './team'

export const deskModel = 'Codex · 远程演示'
export const deskTeamModel = 'Codex · 远程团队'
export const deskTeamUsage = '每次团队任务按需发起最多 6 次 Codex 生图请求，含扩图。'
export type GuestAccess = {
  invited: boolean
  public: boolean
  expiresAt?: number
  remaining?: number
  team: boolean
  trial: boolean
  trialRetry?: boolean
}
export type DeskRequest = { prompt: string; previous?: string; team?: true; recipient?: Actor }

// Only team jobs cache originals on the host. A revision always stays with
// its original engine, including single-agent versions from older clients.
export function deskRequest(
  text: string,
  previous: AppFile | undefined,
  guest: GuestAccess,
  team: boolean,
  recipient?: Actor,
): DeskRequest | { error: string } {
  if (previous && !previous.desk)
    return { error: '只能继续修改本次远程演示生成的原版网页。请新建项目或切回演示生成的版本。' }
  if (guest.trial && previous && !previous.deskTeam)
    return { error: '验收邀请仅支持团队任务，请新建项目或打开团队生成的版本。' }
  if (team && !guest.team) return { error: '当前主机未启用团队模式，请稍后重连。' }
  if (previous && team !== !!previous.deskTeam) return { error: '上一版的生成模式已更改，请刷新后重试。' }
  if (team && !validDeskPrompt(text))
    return { error: '请输入 1 到 ' + MAX_DESK_PROMPT + ' 字的应用需求，并移除无效字符。' }
  try {
    return {
      prompt: team ? text.trim() : deskBrief(text, !!previous),
      previous: previous?.html,
      ...(team ? { team: true, recipient } : {}),
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '无法识别演示需求。' }
  }
}

const unavailable = '暂时无法连接远程演示，请稍后重试。'
const malformed = '远程演示返回的数据不完整，请稍后重试。'
const validBalance = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
type Action = 'redeem' | 'status' | 'submit' | 'read' | 'part' | 'ack' | 'cancel'
async function post(
  action: Action,
  body: object,
  signal = AbortSignal.timeout(8000),
  onRemaining?: (count: number) => void,
) {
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
  // A 429 from the burst or concurrency gate does not spend a credit.
  if (response.status === 429 && response.headers.get('X-Forma-Remaining') === '0') onRemaining?.(0)
  if (response.status >= 500 && (action === 'read' || action === 'part')) throw new TypeError(unavailable)
  const result: unknown = await response.json().catch(() => null)
  signal.throwIfAborted()
  const data = result && typeof result === 'object' ? (result as Record<string, unknown>) : undefined
  if (typeof data?.error === 'string' && data.error) throw Error(data.error)
  if (!response.ok) throw Error(unavailable)
  if (!data) throw Error(malformed)
  if (validBalance(data.remaining)) onRemaining?.(data.remaining)
  return data
}

export async function connectDesk(
  token?: string,
): Promise<{ guest?: GuestAccess; guestUnavailable?: string }> {
  try {
    if (token !== undefined) {
      if (!token) throw Error('邀请链接不完整，请重新连接以查看公开演示状态。')
      await post('redeem', { token })
    }
    const status = await post('status', {})
    if (status.active === false) {
      const reason =
        status.reason === 'expired'
          ? 'Codex 公开试用已结束。'
          : status.reason === 'paused'
            ? 'Codex 公开演示已暂停。'
            : 'Codex 远程演示暂不可用。'
      return { guestUnavailable: reason + '可使用本地引擎或查看团队回放。' }
    }
    if (status.active !== true || typeof status.online !== 'boolean') throw Error(malformed)
    if (!status.online) return { guestUnavailable: 'Codex 演示主机暂时离线。可先使用本地引擎。' }
    const expiresAt = typeof status.expiresAt === 'number' ? status.expiresAt : undefined
    return {
      guest: {
        invited: token !== undefined,
        public: status.public === true,
        remaining: validBalance(status.remaining) ? status.remaining : undefined,
        expiresAt,
        team: status.team === true,
        trial: status.trial === true,
        trialRetry: status.trial === true && status.trialRetry === true,
      },
    }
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

// Only idempotent reads may retry. A new submission would consume another use.
async function read(action: 'read' | 'part', body: object, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    const timeout = AbortSignal.timeout(15000)
    try {
      return await post(action, body, AbortSignal.any([signal, timeout]))
    } catch (error) {
      signal.throwIfAborted()
      if (!(error instanceof TypeError) && !timeout.aborted) throw error
      if (attempt >= 2) throw Error(unavailable)
      await waitForPoll(signal)
    }
  }
}

const isDigest = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)

async function downloadPage(id: string, parts: unknown, expected: unknown, signal: AbortSignal) {
  if (
    typeof parts !== 'number' ||
    !Number.isSafeInteger(parts) ||
    parts < 1 ||
    parts > Math.ceil(MAX_HTML / PART_BYTES) ||
    !isDigest(expected)
  )
    throw Error(malformed)
  const bytes = new Uint8Array(Math.min(MAX_HTML, parts * PART_BYTES))
  const count = parts
  let next = 0
  let length = 0
  async function download() {
    while (next < count) {
      const index = next++
      const { part } = await read('part', { id, index }, signal)
      if (typeof part !== 'string' || !part || part.length > 4 * Math.ceil(PART_BYTES / 3))
        throw Error(malformed)
      const data = atob(part)
      const offset = index * PART_BYTES
      if (!data.length || offset + data.length > bytes.length) throw Error(malformed)
      if (index + 1 === parts) length = offset + data.length
      else if (data.length !== PART_BYTES) throw Error(malformed)
      for (let i = 0; i < data.length; i++) bytes[offset + i] = data.charCodeAt(i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, parts) }, download))
  // A multibyte character can span parts. Verify the raw bytes once before
  // decoding, preserving whitespace and any BOM for the next revision.
  const page = bytes.subarray(0, length)
  if ((await digest(page)) !== expected) throw Error('远程作品校验失败，已保留上一版。')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(page)
}

function teamProgress(report: Report) {
  const seen = new Map<string, string>()
  const originals = new Map<string, { hash: string; step: Step }>()
  return {
    update(steps: unknown[]) {
      for (const raw of steps) {
        const step = parseStep(raw)
        const signature = JSON.stringify(raw)
        if (seen.get(step.id) === signature) continue
        seen.set(step.id, signature)
        originals.delete(step.id)
        if (step.image?.src) {
          const hash = (raw as { image: { originalDigest?: unknown } }).image.originalDigest
          if (isDigest(hash)) originals.set(step.id, { hash, step })
          report({ ...step, image: { ...step.image, thumbnail: true } })
        } else report(step)
      }
    },
    async restore(html: string, signal: AbortSignal) {
      // Never guess by layer name or order. Unused assets stay clearly marked
      // as thumbnails, even if a different sheet has the same dimensions.
      const checked = new Set<string>()
      for (const [src] of html.matchAll(/data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+={0,2}/gi)) {
        if (!originals.size) break
        if (checked.has(src) || !imageFormat(src)) continue
        checked.add(src)
        const hash = await digest(src)
        signal.throwIfAborted()
        for (const [id, entry] of originals) {
          if (entry.hash !== hash || !entry.step.image) continue
          report({ ...entry.step, image: { ...entry.step.image, src } })
          originals.delete(id)
        }
      }
    },
  }
}

export async function generateDesk(
  request: DeskRequest,
  variant: Variant,
  onRemaining: (count: number) => void,
  signal: AbortSignal,
  report: Report,
) {
  signal.throwIfAborted()
  const { team, recipient, prompt, previous } = request
  const downloads = new AbortController()
  const deadline = AbortSignal.any([
    signal,
    downloads.signal,
    AbortSignal.timeout(team ? TEAM_JOB_MS : 260_000),
  ])
  const coordinator: Report = team ? (step) => report({ ...step, actor: 'mike' }) : report
  const progress = team && teamProgress(report)
  let finish: ReturnType<typeof startStep> | undefined = startStep(
    coordinator,
    'session',
    '提交远程演示任务',
    prompt,
  )
  const body = team
    ? { team, recipient, prompt, variant, previousDigest: previous && (await digest(previous)) }
    : { prompt, variant, previous }
  deadline.throwIfAborted()
  // Keep the short submission alive until its ID arrives, including a stop that
  // races acceptance. A stopped run must still cancel the accepted task by ID.
  const { id } = await post('submit', body, undefined, onRemaining)
  if (typeof id !== 'string' || !id) throw Error(malformed)
  let lastPhase: string | undefined
  try {
    while (true) {
      await waitForPoll(deadline)
      const result = await read('read', { id }, deadline)
      const { phase, steps } = result
      if (progress && steps !== undefined) {
        if (!Array.isArray(steps)) throw Error(malformed)
        if (steps.length) {
          finish?.()
          finish = undefined
          progress.update(steps)
        }
      }
      if (phase === 'done') {
        finish?.()
        let html = result.html
        if (progress) {
          finish = startStep(coordinator, 'read', '接收作品并校验原图')
          const page = await downloadPage(id, result.parts, result.digest, deadline)
          await progress.restore(page, deadline)
          html = page
          finish()
        }
        if (typeof html !== 'string' || !html) throw Error(malformed)
        deadline.throwIfAborted()
        void post('ack', { id }).catch(() => {})
        if (result.backend !== undefined && !validBackend(result.backend)) throw Error(malformed)
        return { html, backend: result.backend }
      }
      if (phase === 'failed') throw Error('远程生成失败，请稍后重试。')
      if (phase === 'cancelled') throw Error('远程任务已取消。')
      if (typeof phase !== 'string' || !Object.hasOwn(phases, phase)) throw Error(malformed)
      if (finish && lastPhase !== phase) {
        finish()
        const [kind, title] = phases[phase as keyof typeof phases]
        finish = startStep(coordinator, kind, title)
        lastPhase = phase
      }
    }
  } catch (error) {
    downloads.abort()
    void post('cancel', { id }).catch(() => {})
    throw error
  }
}
