import { loadOriginal, type Progress } from '../scenes'
import { blank, uid, type GameExample, type Project } from '../model'
import { inheritState } from '../store'

type CapturedGame = Exclude<GameExample, 'christmas'>

async function sample(example: CapturedGame, progress?: Progress) {
  if (example === 'panorama-hd' || example === 'winter-fast') {
    const latest = example === 'winter-fast'
    const [{ recording, request }, { html, images }] = await Promise.all([
      latest ? import('./winter-fast-run') : import('./panorama-hd-run'),
      loadOriginal(example + '-1', progress),
    ])
    return {
      recording: recording(images),
      request,
      name: latest ? '圣诞奇遇夜 · 幸运礼盒' : '圣诞礼盒 · 高清全景',
      html,
      summary: latest
        ? '任选一只礼盒拆开惊喜，点击「抽奖记录」查看奖品。点「4× 回放」查看团队绘制背景、盒身、盒盖和奖品，向两侧扩图并编排开盖动画的全过程。'
        : '点击礼盒揭晓奖品，拉宽预览可查看高清全景。点「4× 回放」查看团队如何向两侧扩图、组合盒身与盒盖，并编排开盒动画。',
    }
  }
  if (example === 'panorama') {
    const { recording, request } = await import('./panorama-run')
    const { panoramaPage } = await import('./panorama-page')
    return {
      recording,
      request,
      name: '圣诞礼盒 · 雪夜全景',
      html: panoramaPage,
      summary:
        '任选一只礼盒拆开惊喜，拉宽预览可看到两侧的雪景。点「4× 回放」查看团队如何向左右扩图、拼接全景并编排开盒动画。',
    }
  }
  if (example === 'unbox') {
    const { recording, request } = await import('./unbox-run')
    const { unboxPage } = await import('./unbox-page')
    return {
      recording,
      request,
      name: '圣诞礼盒 · 开盖抽奖',
      html: unboxPage,
      summary:
        '任选一只礼盒，揭开盒盖查看奖品。点「4× 回放」可查看团队如何分别生成场景、盒身、盒盖和奖品。打开图集可逐格查看和下载透明素材。',
    }
  }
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

export async function gameExample(
  projects: Project[],
  example: CapturedGame,
  progress?: Progress,
): Promise<Project> {
  const saved = projects.find((p) => p.example === example && p.versions[0]?.recorded)
  if (saved) return { ...saved, active: 0 }
  const { name, html, recording, request, summary } = await sample(example, progress)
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

// Loading the reviewed sample is opt-in. Keep the original capture and any
// subsequent user edits intact, and link the new branch to the original file.
export async function reviewExample(projects: Project[]): Promise<Project> {
  const project = await gameExample(projects, 'layers')
  const { reviewedPage } = await import('./layered-page')
  const active = project.versions.findIndex((v) => v.recorded && v.files[0]?.html === reviewedPage)
  if (active !== -1) return { ...project, active }
  const { request, recording } = await import('./layered-review')
  const original = project.versions[0].files[0]
  const file = { ...original, id: uid(), html: reviewedPage, published: undefined, model: recording.model }
  let summary =
    '团队沿用三张原图，修复横屏连续点击误抽和多标签页记录互相覆盖。通过版本历史可查看最初的生成过程。'
  try {
    inheritState(original.id, file.id)
  } catch {
    summary += ' 原版的本地记录未能复制。'
  }
  return {
    ...project,
    active: project.versions.length,
    versions: [
      ...project.versions,
      {
        id: uid(),
        parent: original.id,
        chosen: 0,
        time: Date.now(),
        prompt: request,
        files: [file],
        runs: [recording],
        recorded: true,
        summary,
      },
    ],
  }
}
