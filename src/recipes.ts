import { board } from './recipes/board'
import { draw } from './draw'
import { focus } from './recipes/focus'
import { budget } from './recipes/budget'
import { tracker } from './recipes/tracker'
import { runtime, style } from './recipes/shared'
import type { Kind, Options } from './model'

type Recipe = Exclude<Kind, 'travel' | 'fusion'>

function minutes(prompt: string, type: 'focus' | 'rest') {
  const pattern =
    type === 'focus'
      ? /(?:专注|工作|学习|番茄钟?|focus|work)(?:时间|时长|改成|改为|为|设置为|设为|到|：|:|每次|\s)*(\d{1,3})\s*(?:分|min)/gi
      : /(?:休息|暂停|放松|break|rest)(?:时间|时长|改成|改为|为|设置为|设为|到|：|:|每次|\s)*(\d{1,3})\s*(?:分|min)/gi
  const value =
    [...prompt.matchAll(pattern)].at(-1)?.[1] ??
    (type === 'focus'
      ? prompt.match(/(\d{1,3})\s*(?:分钟?|mins?)\s*(?:的)?(?:番茄|专注|focus|pomodoro)/i)?.[1]
      : undefined) ??
    (type === 'focus' && !/(休息|rest|break|暂停|放松)/i.test(prompt)
      ? prompt.match(/(\d{1,3})\s*(?:分钟?|mins?)/i)?.[1]
      : undefined)
  return value && +value > 0 && +value <= 180 ? +value : type === 'focus' ? 25 : 5
}

function limit(prompt: string) {
  const match = [
    ...prompt.matchAll(
      /(?:预算|上限|budget)\s*(?:(?:为|设置为|设为|改成|改为|是|：|:)\s*)?(?:[￥¥]\s*)?(\d[\d,]*\.?\d*)\s*(万|k)?/gi,
    ),
  ].at(-1)
  if (!match) return 3000
  const number = Number(match[1].replaceAll(',', '')) * (match[2] === '万' ? 10000 : match[2] ? 1000 : 1)
  return number >= 0.01 && number <= 1e8 ? number : 3000
}

function habits(prompt: string) {
  const list = prompt.match(
    /(?:记录|追踪|跟踪|管理|包括|添加|习惯[：:]|打卡[：:])\s*([^，。；\n]{1,90})/u,
  )?.[1]
  if (list && /[、,和]/u.test(list)) {
    const parts = [
      ...new Set(
        list
          .replace(/^(每天|每日)/u, '')
          .split(/[、,和]/u)
          .map((x) => x.trim())
          .filter((x) => x && x.length <= 16),
      ),
    ]
    if (parts.length > 1) return parts.slice(0, 10)
  }
  const items = prompt.match(
    /早起|早睡|运动|阅读|喝水|学习|冥想|英语|跑步|健身|瑜伽|写日记|背单词|散步|写作|画画|拉伸|游泳/gu,
  )
  return items ? [...new Set(items)] : ['晨间慢跑', '阅读 30 分钟', '补充水分', '练习口语', '睡前冥想']
}

function initialTasks(prompt: string) {
  const items = prompt.match(/(?:任务|待办|任务清单|初始任务|预置任务)\s*[：:]\s*([^，。；\n]+)/u)?.[1]
  return items
    ?.split(/[、,]/u)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function recipe(kind: Recipe, opts: Options): string {
  if (kind === 'draw') return draw(opts)
  const page = { board, focus, budget, tracker }[kind]
  const accent = opts.accent && /^#[\da-f]{6}$/i.test(opts.accent) ? opts.accent : page.color
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(accent.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const onAccent = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#121923' : '#fff'
  const title = (opts.title?.trim() || page.title)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
  const prompt = opts.prompt ?? ''
  const config = {
    variant: opts.variant === 'B' ? 'B' : 'A',
    ...((kind === 'board' || kind === 'focus') && { tasks: initialTasks(prompt) }),
    ...(kind === 'focus' && { work: minutes(prompt, 'focus'), rest: minutes(prompt, 'rest') }),
    ...(kind === 'budget' && { limit: limit(prompt) }),
    ...(kind === 'tracker' && { habits: habits(prompt) }),
  }
  return `<!doctype html>
<html lang="zh-CN" class="${opts.dark ? 'dark' : 'light'} ${config.variant}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
:root{--accent:${accent};--on-accent:${onAccent}}
${style}
${page.css}
</style>
</head>
<body>
<main>
<header><div class="brand"><span class="logo">${page.mark}</span><h1>${title}</h1></div><div id="actions"></div></header>
<div id="warning" role="alert" hidden>无法保存更改，请检查浏览器存储空间。</div>
<div id="app"></div>
</main>
<dialog><form><div class="row"><h2 id="dialogTitle"></h2><button type="button" aria-label="关闭" id="close">×</button></div>
<div id="fields"></div><div class="foot"><button id="remove" type="button" class="danger">删除</button><button type="button" class="primary" id="submit">保存</button></div></form></dialog>
<script>
(() => {
const config = ${JSON.stringify(config).replaceAll('<', '\\u003c')};
const key = "forma.${kind}.v1";
${runtime}
${page.js}
draw();
})();
</script>
</body></html>`
}
