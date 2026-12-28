import { blank, uid, type Project, type Revision, type AppFile } from '../model'
import first from './coffee-v1.html?raw'
import second from './coffee-v2.html?raw'

export function coffeeExample(): Project {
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
  return { ...project, name: '山雾手冲', example: 'coffee', active: 1, versions }
}
