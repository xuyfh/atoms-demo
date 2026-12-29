import { blank, uid, type Project } from '../model'
import { recording, request } from './snow-run'
import { snowPage } from './snow-page'

export function snowExample(projects: Project[] = []): Project {
  const saved = projects.find((p) => p.example === 'christmas-ai' && p.versions[0]?.recorded)
  if (saved) return { ...saved, active: 0 }
  const name = '圣诞惊喜礼盒'
  return {
    ...blank(),
    name,
    example: 'christmas-ai',
    active: 0,
    versions: [
      {
        id: uid(),
        chosen: 0,
        time: Date.now(),
        prompt: request,
        files: [{ id: uid(), title: name, model: recording.model, html: snowPage, opts: { variant: 'A' } }],
        runs: [recording],
        recorded: true,
        summary:
          '这次 Codex 团队自行生成了雪村背景和开箱游戏。点击中央礼盒揭晓礼物，在右上角查看抽奖记录。选择「4× 回放」可查看实时生图的原始过程。',
      },
    ],
  }
}
