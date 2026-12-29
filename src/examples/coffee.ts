import { blank, uid, type Project, type Revision, type AppFile } from '../model'
import first from './coffee-v1.html?raw'
import second from './coffee-v2.html?raw'
import third from './coffee-v3.html?raw'
import { recording, request } from './coffee-run'

function recordedEdit(parent: string): Revision {
  return {
    id: uid(),
    chosen: 0,
    parent,
    time: Date.now(),
    prompt: request,
    files: [
      {
        id: uid(),
        title: '山雾手冲 · 自选冰量',
        model: 'Codex CLI · 回放',
        html: third,
        opts: { variant: 'A' },
      },
    ],
    runs: [recording],
    recorded: true,
    summary: '冰手冲现在可以选择 30%、40% 或 50% 的冰量，保存配方时会记住选择。',
  }
}

// Upgrade only the untouched two-version sample, never a user's own branch.
export function withRecording(p: Project): Project {
  if (p.example !== 'coffee' || p.versions.length !== 2 || p.versions[1].files[0].html !== second) return p
  const next = recordedEdit(p.versions[1].files[0].id)
  return { ...p, versions: [...p.versions, next] }
}

export function coffeeExample(projects: Project[] = []): Project {
  const existing = projects.find((p) => p.example === 'coffee' && p.versions.some((v) => v.recorded))
  if (existing) return { ...existing, active: existing.versions.findIndex((v) => v.recorded) }
  const project = blank()
  const prompts = [
    '做一个精品手冲咖啡配方计算器，名字叫「山雾手冲」。输入咖啡粉克数和粉水比，实时显示总水量与三段累计注水量，能保存并删除命名配方。默认 15 克、1:16。用浅奶油纸色、浓咖啡色和少量橙红，画一幅细致的复古手冲壶和滤杯 SVG 插画，桌面左右分栏，手机紧凑。',
    '保留原有计算和已保存配方，新增「冰手冲」开关。开启后总水量的 40% 改为冰块，其余热水按原比例分段注入，清楚显示冰量与热水量。保存配方时一并记住冷热选项。',
  ]
  const versions: Revision[] = []
  for (const [index, html] of [first, second].entries()) {
    const file: AppFile = {
      id: uid(),
      title: index ? '山雾手冲 · 冷热配方' : '山雾手冲 · 热手冲',
      model: 'Codex CLI · 预生成',
      html,
      opts: { variant: 'A' },
    }
    versions.push({
      id: uid(),
      chosen: 0,
      time: Date.now(),
      files: [file],
      prompt: prompts[index],
      parent: versions[index - 1]?.files[0].id,
      summary: index
        ? '第二版加入了冰手冲。点击上一版可回到初始设计。'
        : '第一版支持分段注水计算与配方保存。',
    })
  }
  return withRecording({ ...project, name: '山雾手冲', example: 'coffee', active: 2, versions })
}
