export const teamUsage =
  '团队协作和生图会额外使用本机 Codex 额度。每个方案最多发起 6 次生图请求，含左右扩图。'

export const members = {
  mike: { name: 'Mike', role: '团队领导', description: '统筹分工并验收交付' },
  emma: { name: 'Emma', role: '产品经理', description: '梳理用户需求和验收条件' },
  bob: { name: 'Bob', role: '架构师', description: '设计数据结构和交互方案' },
  alex: { name: 'Alex', role: '工程师', description: '实现页面并检查脚本' },
} as const
export type Actor = keyof typeof members
export function isActor(value: unknown): value is Actor {
  return typeof value === 'string' && Object.hasOwn(members, value)
}
