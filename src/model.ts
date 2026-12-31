import type { Actor } from './team'
export const kinds = ['travel', 'board', 'focus', 'budget', 'tracker', 'draw', 'fusion'] as const
export type Kind = (typeof kinds)[number]
export type Variant = 'A' | 'B'
export type Mode = 'local' | 'cloud' | 'direct' | 'codex'
export const stepKinds = [
  'plan',
  'delegate',
  'session',
  'read',
  'write',
  'command',
  'tool',
  'image',
  'generate',
  'check',
  'repair',
  'message',
] as const
export const runStates = ['running', 'done', 'failed', 'cancelled'] as const
export interface TeamTask {
  actor: Exclude<Actor, 'mike'>
  title: string
  description: string
}
export const imageLayers = {
  background: '背景',
  props: '前景道具',
  boxes: '盒身',
  lids: '盒盖',
  prizes: '奖品',
} as const
export interface GeneratedImage {
  id: string
  name: string
  layer?: keyof typeof imageLayers
  columns?: number
  rows?: number
  src?: string
  thumbnail?: true
  width?: number
  height?: number
}
export interface Step {
  image?: GeneratedImage
  illustration?: 'winter-sky.avif'
  handoff?: boolean
  tasks?: TeamTask[]
  actor?: Actor
  id: string
  kind: (typeof stepKinds)[number]
  title: string
  detail?: string
  status: (typeof runStates)[number]
  at: number
  ended?: number
}
export interface Run {
  variant: Variant
  model?: string
  publicCodex?: true
  steps: Step[]
  started: number
  ended?: number
  status: Step['status']
}
export interface Attempt {
  recipient?: Actor
  originalRequest?: string
  id: string
  prompt: string
  runs: Run[]
}
export type Options = {
  variant: Variant
  accent?: string
  dark?: boolean
  title?: string
  prompt?: string
  scale?: number
  square?: boolean
}
export interface AppFile {
  desk?: true
  deskTeam?: true
  backend?: string
  published?: string
  // Only a clone loses its original execution history. Refer to the img in
  // that immutable snapshot rather than storing a second copy of its bytes.
  clonedLayers?: Array<Omit<GeneratedImage, 'src'> & { index: number }>
  id: string
  title: string
  html: string
  model: string
  issues?: string[]
  repaired?: boolean
  kind?: Kind
  opts: Options
}
export interface Revision {
  recipient?: Actor
  originalRequest?: string
  runs?: Run[]
  recorded?: boolean
  id: string
  prompt: string
  time: number
  files: AppFile[]
  chosen: number
  parent?: string
  summary: string
}
export type GameExample =
  | 'christmas'
  | 'christmas-ai'
  | 'layers'
  | 'unbox'
  | 'panorama'
  | 'panorama-hd'
  | 'winter-fast'
export interface Project {
  description?: string
  lastAttempt?: Attempt
  example?: 'coffee' | 'team' | GameExample
  id: string
  name: string
  updated: number
  versions: Revision[]
  active: number
}
export const uid = () => crypto.randomUUID()
export function current(project: Project) {
  const rev = project.versions[project.active]
  return rev?.files[rev.chosen] as AppFile | undefined
}
export function blank(): Project {
  return { id: uid(), name: '未命名项目', updated: Date.now(), versions: [], active: -1 }
}

export const ideas: Record<Kind, string> = {
  fusion:
    '请用 React 从零实现一个可玩的 2048 数字合并游戏，4×4 棋盘，方向键和滑动操作，记录分数、最高分，支持撤销和重新开始。',
  draw: '做一个节日礼物抽奖转盘，支持每日签到和查看礼物记录。',
  travel: '设计一个富士山三日游行程助手，带插画封面，能按天查看、添加行程和打卡。',
  board: '做一个项目任务看板，支持设置优先级、筛选和移动任务。',
  focus: '创建一个 25 分钟番茄钟，搭配今天的待办清单。',
  budget: '做一个日常记账本，能添加支出、查看分类统计和剩余预算。',
  tracker: '生成一个习惯打卡应用，记录每日阅读、运动和喝水。',
}
export const labels: Record<Kind, string> = {
  fusion: '2048 数字合并',
  draw: '节日抽奖',
  travel: '旅行手帐',
  board: '任务看板',
  focus: '专注计时',
  budget: '日常记账',
  tracker: '习惯打卡',
}
