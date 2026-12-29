import { blank, uid, type Project } from '../model'

async function sample(example: 'christmas-ai' | 'layers') {
  if (example === 'layers') {
    const { recording, request } = await import('./layered-run')
    const { layeredPage } = await import('./layered-page')
    return {
      recording,
      request,
      name: '圣诞雪夜礼盒',
      html: layeredPage,
      summary:
        '这是 Codex 团队的原始交付。任选一个礼盒揭晓奖品。点「4× 回放」查看背景、道具和奖品并行生成的过程，拖动进度条可逐步查看每张图。',
    }
  }
  const { recording, request } = await import('./snow-run')
  const { snowPage } = await import('./snow-page')
  return {
    recording,
    request,
    name: '圣诞惊喜礼盒',
    html: snowPage,
    summary:
      '这次 Codex 团队自行生成了雪村背景和开箱游戏。点击中央礼盒揭晓礼物，在右上角查看抽奖记录。选择「4× 回放」可查看实时生图的原始过程。',
  }
}

export async function gameExample(projects: Project[], example: 'christmas-ai' | 'layers'): Promise<Project> {
  const saved = projects.find((p) => p.example === example && p.versions[0]?.recorded)
  if (saved) return { ...saved, active: 0 }
  const { name, html, recording, request, summary } = await sample(example)
  return {
    ...blank(),
    name,
    example,
    active: 0,
    versions: [
      {
        id: uid(),
        chosen: 0,
        time: Date.now(),
        prompt: request,
        files: [{ id: uid(), title: name, model: recording.model, html, opts: { variant: 'A' } }],
        runs: [recording],
        recorded: true,
        summary,
      },
    ],
  }
}
