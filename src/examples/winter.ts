import { blank, uid, type Project } from '../model'
import { winterPages } from './winter-pages'
import { recording, request } from './winter-run'

export function winterExample(projects: Project[] = [], recorded = false): Project {
  const active = recorded ? 0 : 1
  const existing = projects.find((p) => p.example === 'christmas' && p.versions[0]?.recorded && p.versions[1])
  if (existing) return { ...existing, active }
  const name = '圣诞奇遇夜'
  const original = uid()
  const time = Date.now()
  return {
    ...blank(),
    name,
    active,
    example: 'christmas',
    versions: [
      {
        id: uid(),
        chosen: 0,
        time,
        prompt: request,
        files: [
          {
            id: original,
            title: '圣诞奇遇 · 拆礼盒',
            model: recording.model,
            html: winterPages['winter-1'],
            opts: { variant: 'A' },
          },
        ],
        runs: [recording],
        recorded: true,
        summary: 'Mike 把抽奖任务交给 Alex。打开红金礼盒，即可抽取六款虚拟礼物之一。',
      },
      {
        id: uid(),
        parent: original,
        chosen: 0,
        time,
        prompt: '精修版 · 雪村夜景与三色礼盒',
        files: [
          {
            id: uid(),
            title: name,
            model: '示例精修',
            html: winterPages['winter-2'],
            opts: { variant: 'A' },
          },
        ],
        summary:
          '第一版保留了 Codex 团队的原始交付和回放。这一版另加了原创雪村插画，红、蓝、绿三个礼盒任选一个。开盒时会锁定其他礼盒，点「再抽一次」回到上次的选择。',
      },
    ],
  }
}
