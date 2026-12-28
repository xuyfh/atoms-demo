export const kinds = ['travel', 'board', 'focus', 'budget', 'tracker'] as const
export type Kind = (typeof kinds)[number]
export type Variant = 'A' | 'B'
export type Mode = 'local' | 'cloud' | 'direct' | 'codex'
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
  id: string
  prompt: string
  time: number
  files: AppFile[]
  chosen: number
  parent?: string
  summary: string
}
export interface Project {
  example?: 'coffee'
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
  travel: '设计一个富士山三日游行程助手，带插画封面，能按天查看、添加行程和打卡。',
  board: '做一个项目任务看板，支持设置优先级、筛选和移动任务。',
  focus: '创建一个 25 分钟番茄钟，搭配今天的待办清单。',
  budget: '做一个日常记账本，能添加支出、查看分类统计和剩余预算。',
  tracker: '生成一个习惯打卡应用，记录每日阅读、运动和喝水。',
}
export const labels: Record<Kind, string> = {
  travel: '旅行手帐',
  board: '任务看板',
  focus: '专注计时',
  budget: '日常记账',
  tracker: '习惯打卡',
}
