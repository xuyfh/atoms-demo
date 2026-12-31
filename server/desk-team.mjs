import { buildPrompt } from '../src/buildPrompt.mjs'
import { validDeskPrompt } from '../src/desk-protocol.mjs'
import { teamReact } from './standalone-react.mjs'
import { appSpec, backendIssue, needsService, serviceGuide } from './app-contract.mjs'
import { codex } from './codex.mjs'
import { generateImage, requestRaster } from './codex-image.mjs'
import { MAX_HTML, pageIssue } from './html.mjs'
import { actions } from './page-actions.mjs'
import { collectImages, compactPage } from './page-art.mjs'

const roles = {
  mike: '验收团队交付',
  emma: '梳理操作流程和验收要求',
  bob: '设计数据结构和交互方案',
  alex: '实现页面并检查交互',
}
const handoffs = {
  mike: '已复核工程师提交的页面源码并完成验收。',
  emma: '已提交交互流程和验收方案。',
  bob: '已提交技术方案。',
  alex: '已提交页面并通过脚本语法检查，等待 Mike 复核。',
}
const duties = {
  emma: '明确主要操作、边界情况和验收条件。',
  bob: '规划界面状态和本地数据的保存方式。',
  alex: '根据需求实现应用，核对操作反馈与刷新恢复。',
}
const pageActions = new Map([...actions.values()].map(([kind, title, detail]) => [title, { kind, detail }]))
const imageNames = {
  background: '场景背景',
  boxes: '礼盒盒身',
  lids: '独立盒盖',
  props: '透明道具',
  prizes: '奖品图集',
}

// The team's IDs and timestamps belong to createTeam, never to the CLI. Do
// not forward free-form messages, plan descriptions, tool arguments or logs.
// Never duplicate the visitor's free text in the progress snapshot.
function publicStep(step) {
  const { id, actor, kind, at, ended, status, title } = step
  const out = { id, actor, kind, at, ended, status }
  const task = (actor) => ({ actor, title: roles[actor], description: duties[actor] })
  if (kind === 'plan') return { ...out, title: '创建任务', tasks: step.tasks.map((t) => task(t.actor)) }
  if (kind === 'delegate') return { ...out, title: roles[actor], detail: duties[actor] }
  if (kind === 'message') {
    if (step.handoff) return { ...out, title: handoffs[actor], handoff: true }
    return
  }
  if (kind === 'image') {
    const { id, layer, columns, rows, width, height, src } = step.image
    const name = imageNames[layer] ?? '原创插画'
    // Only the runner receives src; it prepares a bounded thumbnail before upload.
    return {
      ...out,
      title: '生成图片 · ' + name,
      detail: step.detail,
      image: { id, name, layer, columns, rows, width, height, src },
    }
  }
  if (kind === 'write' && title === '写入文件 DESIGN.md')
    return {
      ...out,
      title,
      detail: '工程师在独立项目中编写页面布局、视觉方向与交互说明。',
    }
  const action = pageActions.get(title)
  if (action?.kind === kind) {
    const detail =
      kind === 'command' && status === 'done'
        ? action.detail + '\n已通过脚本语法和网页交付检查。'
        : action.detail
    return { ...out, title, detail }
  }
  // These events use only fixed text from the coordinator.
  if (kind === 'tool' || kind === 'check' || kind === 'session')
    return { ...out, title, detail: step.detail, illustration: step.illustration }
}

function disclosureIssue(html, images = collectImages(html)) {
  const source = compactPage(html, images)
  return /file:\/|\/(?:Users|home|private|var|tmp|etc|Volumes|Applications|opt)\/|[a-z]:\\|\.codex\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{20,}|\b(?:Bearer|Basic)\s+[\w.-]{12,}|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(
    source,
  )
    ? '请删除本机路径、凭据或完整邮箱地址。仅用虚构昵称或空白字段作示例，然后重新检查。'
    : undefined
}

function validatePage(html) {
  if (
    typeof html !== 'string' ||
    Buffer.byteLength(html) > MAX_HTML ||
    !html.isWellFormed() ||
    html.includes('\0') ||
    pageIssue(html)
  )
    throw Error()
  const images = collectImages(html)
  if (disclosureIssue(html, images)) throw Error()
  return images.size
}

function renderImage(prompt, budget, signal, layout, panorama) {
  return generateImage(prompt, budget, signal, layout, panorama, (text, stop, layer, reference) =>
    requestRaster(text, stop, layer, reference, true),
  )
}

// The runner supplies a locally authenticated page by digest. Never take
// previous HTML or an arbitrary conversation from the public job payload.
export async function generateDeskTeam(
  { prompt, previous = '', variant, recipient },
  signal,
  onPhase = () => {},
  onStep = () => {},
) {
  try {
    const stop = AbortSignal.any([signal, AbortSignal.timeout(16 * 60_000)])
    stop.throwIfAborted()
    await onPhase('reading')
    if (
      !validDeskPrompt(prompt) ||
      typeof previous !== 'string' ||
      !['A', 'B'].includes(variant) ||
      (recipient !== undefined && (typeof recipient !== 'string' || !Object.hasOwn(roles, recipient)))
    )
      throw Error()
    const delivery = await teamReact(prompt, previous)
    if (delivery) previous = delivery.previous
    const reuse = previous !== '' && validatePage(previous) > 0
    const before = previous ? appSpec(previous) : undefined
    const required = !!before || needsService(prompt)
    const issue = (page) => disclosureIssue(page) || backendIssue(page, required, before)
    // A scene can use the layered image tool. It never replaces the brief.
    const split =
      !previous &&
      /抽奖|盲盒|开盒|开礼盒/.test(prompt) &&
      !/扭蛋|转盘|无需生图|不要生图/.test(prompt) &&
      /圣诞|礼盒|盲盒|开盒/.test(prompt)
    const messages = [
      { role: 'system', content: buildPrompt(variant, !!delivery) + '\n' + serviceGuide(required) },
      ...(previous ? [{ role: 'assistant', content: previous }] : []),
      { role: 'user', content: prompt },
    ]
    await onPhase('writing')
    const output = await codex(
      messages,
      stop,
      previous,
      (step) => {
        const safe = publicStep(step)
        if (safe) onStep(safe)
      },
      {
        team: true,
        react: !!delivery,
        recipient,
        renderImage,
        desk: {
          art: reuse ? 'reuse' : split ? 'split' : 'general',
          disclosureIssue: issue,
          backend: required,
        },
      },
    )
    await onPhase('checking')
    stop.throwIfAborted()
    const html = output.trim()
    validatePage(html)
    if (backendIssue(html, required, before)) throw Error()
    if (html === previous) throw Error()
    return delivery ? delivery.finish(html) : html
  } catch {
    if (signal?.aborted) throw new DOMException('生成已取消。', 'AbortError')
    throw Error('未能完成团队生成。')
  }
}
