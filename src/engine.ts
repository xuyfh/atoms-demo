import { check } from './sandbox'
import {
  connectDesk,
  deskModel,
  deskTeamModel,
  generateDesk,
  type DeskRequest,
  type GuestAccess,
} from './desk-client'
import { buildPrompt } from './buildPrompt.mjs'
import { MAX_HTML, PAGE_LIMIT_LABEL } from './limits.mjs'
import type { Actor } from './team'
import { readGeneration, startStep, type Report } from './runs'
import {
  type AppFile,
  type Kind,
  type Options,
  type Variant,
  type Mode,
  kinds,
  labels,
  uid,
  ideas,
  blank,
  type Project,
} from './model'
import { travel } from './travel'
import { recipe } from './recipes'
import { wantsFusion } from './fusion-brief.mjs'

const vocabulary: Record<Exclude<Kind, 'fusion'>, string> = {
  draw: '抽奖 转盘 幸运转盘 礼物抽奖 抽奖游戏 抽奖转盘 幸运抽奖 raffle spin lottery',
  travel: '富士山 旅行 旅程 行程 旅途 日游 自由行 旅游 出游 日本 河口湖 攻略 travel trip itinerary fuji',
  board:
    '看板 项目 进度 项目管理 任务管理 任务清单 待办 代办 优先级 拖拽 协作 截止日期 todo todos kanban board tasks',
  focus: '番茄钟 番茄工作法 番茄计时 专注 计时器 倒计时 自习钟 工作钟 定时器 学习计时 focus pomodoro timer',
  budget:
    '记账 记帐 账本 账单 开销 开支 消费 支出 花销 花费 理财 收支 预算 财务 随手记 收入 budget expenses finance spending',
  tracker:
    '习惯 打卡 每日 目标 清单 追踪 养成 早起 运动 喝水 阅读 心愿 睡眠 签到 记录器 每天 坚持 tracker habit habits checklist',
}

// Character n-grams work across Chinese word boundaries. Rank by term specificity.
const tokens = (text: string) => {
  const set = new Set<string>()
  for (const word of text.toLowerCase().match(/[a-z]+|[\u3400-\u9fff]+/g) ?? []) {
    if (/^[a-z]/.test(word)) set.add(word)
    else
      for (let i = 0; i < word.length; i++)
        for (let n = 2; n <= 4 && n + i <= word.length; n++) set.add(word.slice(i, i + n))
  }
  return set
}
const textKinds = kinds.filter((kind) => kind !== 'fusion')
const corpus = textKinds.map((k) => tokens(vocabulary[k]))
export function classify(prompt: string): Kind | undefined {
  if (wantsFusion(prompt)) return 'fusion'
  const terms = tokens(prompt)
  const scores = corpus.map((termsOfKind, i) => {
    let score = 0
    for (const t of terms)
      if (termsOfKind.has(t)) {
        const df = corpus.filter((c) => c.has(t)).length
        score +=
          (1 + Math.log(textKinds.length / df)) * (vocabulary[textKinds[i]].split(' ').includes(t) ? 2 : 0.6)
      }
    return score
  })
  const best = Math.max(...scores)
  return best >= 3 ? textKinds[scores.indexOf(best)] : undefined
}
const palette: Record<string, string> = {
  蓝: '#3167df',
  紫: '#8152d9',
  红: '#d33b46',
  绿: '#148766',
  青: '#008998',
  橙: '#e06a24',
  粉: '#d95291',
  黄: '#bd8500',
  黑: '#353642',
  靛: '#504bc2',
  棕: '#956044',
}
const dark = /深色|暗色|暗黑|夜间|黑暗|黑色背景|dark/i
const light = /浅色|日间|亮色|明亮|白色背景|light/i
const alt = /换.*布局|另一种布局|改变布局|切换布局|更换排版|换个排版/
const resize = /大字|放大|字体.*大|更大|小字|缩小|字体.*小/
const radius = /直角|圆角/
const changeName =
  /(?:标题|名字|名称|命名|改名|名叫|起名|叫做|叫)\s*(?:改成|换成|改为|设为|设置为|为|成|是|叫|[:：])?\s*[“「『"'《]?([^，。！？\n”」』"'》,!?]{1,30})/
function plan(prompt: string, previous: AppFile | undefined, variant: Variant, dual: boolean) {
  const title = prompt.match(changeName)?.[1]?.trim()
  const color =
    prompt.match(/#[0-9a-f]{6}\b/i)?.[0] ?? palette[prompt.match(/([蓝紫红绿青橙粉黄黑靛棕])色/)?.[1] ?? '']
  const style = !!(
    title ||
    color ||
    dark.test(prompt) ||
    light.test(prompt) ||
    alt.test(prompt) ||
    resize.test(prompt) ||
    radius.test(prompt)
  )
  const prior = previous?.kind
  const detected =
    classify(prompt.replace(changeName, '')) ?? (!prior && wantsFusion(prompt) ? 'fusion' : undefined)
  const isEdit = !!prior && /改成|改为|调到|改到|换成|再加|设为|增加|添加|调整/.test(prompt)
  const kind =
    prior && (style || !detected || isEdit) && !/新建|重新做|做一个|生成一个|创建一个/.test(prompt)
      ? prior
      : detected
  if (!kind || (previous && !prior && !detected))
    throw Error(
      '本地引擎支持 2048 数字合并、旅行、看板、专注、记账、打卡和抽奖。试试示例，或在模型设置中连接大模型。',
    )
  const same = previous?.kind === kind
  const options: Options = same ? { ...previous.opts } : { variant }
  if (same && !style && !detected && !/\d|[一二三四五六七八九十]天|[一二三四五六七八九十]日/.test(prompt))
    throw Error('这项修改需要连接模型。本地可以改主题色、深浅模式、标题、字号或布局。')
  if (title) options.title = title
  if (color) options.accent = color
  if (dark.test(prompt) || light.test(prompt)) options.dark = dark.test(prompt)
  else if (kind === 'draw' && !same) options.dark = variant === 'A'
  if (radius.test(prompt)) options.square = prompt.includes('直角')
  if (resize.test(prompt)) options.scale = /缩小|小字|字体.*小/.test(prompt) ? 0.92 : 1.12
  if (dual) options.variant = variant
  else if (alt.test(prompt)) options.variant = options.variant === 'A' ? 'B' : 'A'
  if (!same) options.prompt = prompt
  else if (!style || /\d+\s*(天|日|分|元|次)/.test(prompt)) {
    // Keep other parameters (e.g. trip date or break duration) across targeted edits.
    if (kind === 'travel' || kind === 'budget' || kind === 'focus' || kind === 'draw') {
      const part =
        kind === 'focus' && !/专注|番茄|休息|工作|学习|暂停|放松/.test(prompt) && /\d+\s*分/.test(prompt)
          ? '专注 ' + prompt.match(/\d+\s*分/)![0]
          : prompt
      options.prompt = [options.prompt, part].join('\n').slice(-4000)
    } else options.prompt = prompt
  }
  return { kind, options }
}
function localFile(kind: Kind, opts: Options, render: (opts: Options) => string): AppFile {
  let html = render(opts)
  if (opts.scale || opts.square)
    html = html.replace(
      /<\/head>/i,
      '<style>' +
        (opts.scale ? 'body{zoom:' + opts.scale + '}' : '') +
        (opts.square ? 'button,input,article,section,main,div{border-radius:3px!important}' : '') +
        '</style></head>',
    )
  const title =
    opts.title ||
    new DOMParser()
      .parseFromString(html, 'text/html')
      .title.split(/[·|–—]/)[0]
      .trim() ||
    labels[kind]
  return { id: uid(), kind, opts, html, model: '本地引擎', title: title.slice(0, 40) }
}

export const providers = {
  DeepSeek: 'https://api.deepseek.com/v1/chat/completions',
  OpenAI: 'https://api.openai.com/v1/chat/completions',
  SiliconFlow: 'https://api.siliconflow.cn/v1/chat/completions',
}
export type Service = {
  team?: boolean
  recipient?: Actor
  repair?: boolean
  mode: Mode
  provider: keyof typeof providers
  key: string
  a: string
  b: string
}
type GenerationService = Service & { guest?: { request: DeskRequest; onRemaining: (count: number) => void } }
export const defaults: Service = { mode: 'local', provider: 'DeepSeek', key: '', a: 'deepseek-chat', b: '' }
export type Capabilities = {
  models: string[]
  codex: boolean
  team: boolean
  guest?: GuestAccess
  guestUnavailable?: string
}
export const offline: Capabilities = { models: [], codex: false, team: false }
async function deskCapabilities(token?: string): Promise<Capabilities> {
  const result = await connectDesk(token)
  return { ...offline, ...result, team: !!result.guest?.team, models: result.guest ? [deskModel] : [] }
}
export async function config(): Promise<Capabilities> {
  const token = new URLSearchParams(location.hash.slice(1)).get('desk')
  if (token !== null) history.replaceState(null, '', location.pathname + location.search)
  if (location.hostname.endsWith('.github.io')) return offline
  if (location.hostname.endsWith('.chatgpt.site')) return deskCapabilities(token ?? undefined)
  try {
    const response = await fetch('./api/config', {
      signal: AbortSignal.timeout(4500),
      cache: 'no-store',
      redirect: 'error',
    })
    if (!response.ok) return offline
    const body = await response.json()
    if (body?.desk === true) return deskCapabilities(token ?? undefined)
    const models =
      body?.available === true && Array.isArray(body.models)
        ? body.models.filter((m: unknown): m is string => typeof m === 'string' && !!m.trim())
        : []
    return { models, codex: body?.codex === true, team: body?.codex === true && body?.team === true }
  } catch {
    return offline
  }
}
async function remote(
  prompt: string,
  previous: AppFile | undefined,
  variant: Variant,
  service: GenerationService,
  signal: AbortSignal,
  report: Report,
  draft?: (html: string) => void,
): Promise<AppFile> {
  const direct = service.mode === 'direct'
  const codex = service.mode === 'codex'
  const guest = service.mode === 'cloud' ? service.guest : undefined
  if (guest) {
    const { html: page, backend } = await generateDesk(
      guest.request,
      variant,
      guest.onRemaining,
      signal,
      report,
    )
    const team = guest.request.team
    return {
      ...remoteFile(page, variant, prompt, team ? deskTeamModel : deskModel, true),
      desk: true,
      ...(backend ? { backend } : {}),
      ...(team ? { deskTeam: true as const } : {}),
    }
  }
  const model = variant === 'B' && service.b.trim() ? service.b.trim() : service.a.trim()
  const source = previous?.html
  const body = direct
    ? {
        model,
        messages: [
          { role: 'system', content: buildPrompt(variant) },
          { role: 'user', content: (source ? '现有源码：\n' + source + '\n\n' : '') + '需求：' + prompt },
        ],
        stream: false,
      }
    : {
        prompt,
        variant,
        previous: source,
        provider: codex ? 'codex' : undefined,
        ...(codex && service.team ? { team: true, recipient: service.recipient } : {}),
      }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (direct) headers.Authorization = 'Bearer ' + service.key.trim()
  if (codex) headers.Accept = 'application/x-ndjson'
  const complete = !codex ? startStep(report, 'generate', previous ? '修改网页' : '生成网页') : null
  const response = await fetch(direct ? providers[service.provider] : './api/generate', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.any([
      signal,
      AbortSignal.timeout(codex ? (service.team ? 930_000 : 630_000) : 105_000),
    ]),
    redirect: 'error',
    credentials: 'omit',
  })
  const result =
    codex && response.ok && response.headers.get('content-type')?.split(';')[0] === 'application/x-ndjson'
      ? await readGeneration(response, report, service.team ? draft : undefined)
      : await response.json().catch(() => null)
  if (!response.ok)
    throw Error(
      !direct && typeof result?.error === 'string'
        ? result.error
        : '模型请求失败（' + response.status + '），请检查密钥、模型名称或额度。',
    )
  const raw = direct ? result?.choices?.[0]?.message?.content : result?.html
  const file = remoteFile(raw, variant, prompt, direct ? model : result.model)
  complete?.('已收到完整的 index.html。')
  return file
}
function remoteFile(raw: unknown, variant: Variant, prompt: string, model: string, exact = false): AppFile {
  const page =
    typeof raw === 'string' ? raw.match(/(?:<!doctype html>\s*)?<html[\s\S]*?<\/html>/i)?.[0] : undefined
  // The desk verifies previous HTML byte for byte. Keep whitespace and the original doctype.
  const html = exact && page && typeof raw === 'string' ? raw : page
  if (!html || !/<script[\s>]/i.test(html)) throw Error('返回的网页不完整或没有交互脚本，请重试。')
  if (html.length > MAX_HTML || new Blob([html]).size > MAX_HTML)
    throw Error('网页超过 ' + PAGE_LIMIT_LABEL + '，请减少素材后重试。')
  // Parse titles in an inert template. Detached HTML documents can still fetch subresources.
  const template = document.createElement('template')
  template.innerHTML = html
  const title =
    template.content.querySelector('title')?.textContent?.trim().slice(0, 40) || prompt.slice(0, 16)
  return { id: uid(), opts: { variant }, title, html, model }
}
export async function generate(
  prompt: string,
  previous: AppFile | undefined,
  variant: Variant,
  dual: boolean,
  service: GenerationService,
  signal: AbortSignal,
  report: Report,
  draft?: (html: string) => void,
) {
  if (service.mode !== 'local') {
    const candidate = await check(
      await remote(prompt, previous, variant, service, signal, report, draft),
      signal,
      report,
    )
    if (!candidate.issues.length || service.mode !== 'direct' || !service.repair) return candidate
    const repaired = startStep(report, 'repair', '尝试自动修复', candidate.issues.join('、'))
    try {
      const feedback =
        '原需求：' +
        prompt +
        '。请保留已实现的功能，修复浏览器试运行发现的问题：' +
        candidate.issues.join('，') +
        '。'
      const revised = await check(
        await remote(feedback, candidate, variant, service, signal, report),
        signal,
        report,
      )
      if (revised.issues.length < candidate.issues.length) {
        repaired('复测问题减少，已采用修复稿。')
        return { ...revised, repaired: true }
      }
      repaired('复测问题未减少，保留原稿。', true)
    } catch {
      signal.throwIfAborted()
      repaired('修复请求未完成，保留原稿。', true)
    }
    return candidate
  }
  signal.throwIfAborted()
  const planned = startStep(report, 'tool', '匹配本地模板')
  const { kind, options } = plan(prompt, previous, variant, dual)
  planned('已选择「' + labels[kind] + '」的 ' + options.variant + ' 版布局。')
  const compiled = startStep(report, 'generate', '生成 index.html')
  const render =
    kind === 'fusion'
      ? (await import('./fusion-page')).fusionPage
      : kind === 'travel'
        ? travel
        : (opts: Options) => recipe(kind, opts)
  signal.throwIfAborted()
  const file = localFile(kind, options, render)
  if (file.html === previous?.html && !dual)
    throw Error('当前版本已经是这个样式，或本地引擎无法完成这项修改。可换个要求，或连接大模型。')
  compiled('已在浏览器中生成「' + file.title + '」的单文件网页。')
  return check(file, signal, report)
}
export function seed(): Project {
  const prompt = ideas.travel
  const files = (['A', 'B'] as const).map((variant) => localFile('travel', { variant, prompt }, travel))
  return {
    ...blank(),
    name: '富士山漫游记',
    active: 0,
    versions: [
      {
        prompt,
        files,
        chosen: 0,
        id: uid(),
        time: Date.now(),
        summary: '做好了两版旅行手帐。你可以切换日期、编辑行程，游览后点一下打卡。改动会自动保存在本机。',
      },
    ],
  }
}
