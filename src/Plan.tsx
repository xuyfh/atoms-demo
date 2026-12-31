import { useId, useState } from 'react'
import { ArrowRight, Check, ClipboardList } from 'lucide-react'
import { classify } from './engine'
import { labels } from './model'
import { MAX_DESK_PROMPT } from './desk-protocol.mjs'
import './plan.css'

type Props = {
  prompt: string
  hasFile: boolean
  mode: 'local' | 'guided' | 'freeform'
  confirm: (text: string) => void
  cancel: () => void
}

const event = /圣诞|元旦|新年|跨年|春节|七夕|情人节|万圣|节日|庆典|活动|派对|年会|聚会|生日|event|christmas/i
const store = /电商|商店|商城|店铺|网店|零售|购物|shop|store/i
const specific =
  /抽奖|转盘|刮刮|落地页|活动页|邀请函|报名|表单|管理后台|仪表盘|官网|作品集|计算器|生成器|播放器|记事本|编辑器|倒数|小游戏|购物车|下单|结算|问卷|投票|相册|博客|简历|清单|可视化|拖动|筛选|导出|搜索|landing page|calculator|dashboard|portfolio/i

export function shouldClarify(prompt: string): boolean {
  const text = prompt.trim()
  if (!text || specific.test(text) || classify(text.replace(/项目(?!管理|进度|看板|任务)/g, ''))) return false
  if (/支持|能让|用户能|用户可以|需要有|包含|用于|用来|改为|改成|修改|优化|调整|增加/.test(text)) return false
  return (
    text.length <= 60 &&
    (event.test(text) ||
      store.test(text) ||
      /网站|网页|页面|产品|项目|应用|小程序|工具|平台|系统|游戏|\b(app|website|game)\b/i.test(text))
  )
}

function directions(prompt: string, local: boolean) {
  if (event.test(prompt))
    return {
      question: '希望大家怎么参与这次活动？',
      choices: ['活动落地页', '互动抽奖游戏', '活动管理后台'],
      hint: '例如，同事在年会现场用手机参与',
    }
  if (store.test(prompt))
    return {
      question: '这次主要想做店铺的哪一部分？',
      choices: ['商品展示页', '购物下单流程', '订单管理后台'],
      hint: '例如，顾客在手机上浏览新品',
    }
  return {
    question: '你最想先做出哪一种体验？',
    choices: local ? Object.values(labels) : ['介绍展示页', '交互小工具', '数据管理后台'],
    hint: '例如，给第一次使用的访客在手机上体验',
  }
}

// These are editable starting points. Keep local plans specific to the engine's existing templates.
const templates = {
  fusion: [
    '在 4×4 棋盘用方向键或滑动合并数字，目标为 2048。',
    '合并正确计分，无效移动不新增方块，可撤销、重开并在刷新后继续。',
  ],
  draw: ['展示奖品，点击转盘抽取礼物，记录结果。', '抽奖期间不可重复点击，重新打开仍能看到记录。'],
  travel: ['按天查看旅行日程和行李清单。', '切换日期后可添加行程，勾选后状态可见。'],
  focus: ['使用番茄钟切换专注和休息。', '开始、暂停、继续和重置时，剩余时间正确。'],
  tracker: ['按日期为习惯打卡，查看完成情况。', '勾选和取消后，对应日期的状态随之更新。'],
  board: ['在看板里按状态管理任务。', '可新增任务并移动到另一列，列内数量随之更新。'],
  budget: ['填写支出和分类，汇总已用金额和剩余预算。', '新增一笔支出后，金额和分类统计同步变化。'],
}

function outline(request: string, hasFile: boolean, mode: Props['mode']) {
  if (hasFile)
    return ['按上面的要求修改现有页面，保留无关功能和已有数据。', '修改结果可见，原来的主要操作仍可完成。']
  if (mode === 'freeform')
    return ['按上述需求实现核心功能和交互。', '能从入口走到结果，每次操作都有明确反馈，刷新后可恢复进度。']
  const kind = classify(request)
  if (mode === 'local' && kind) return templates[kind]
  if (/抽奖|转盘|刮刮/.test(request))
    return ['展示奖项和规则，点击抽奖后揭晓结果。', '抽奖中不能重复触发，结束后能看清奖品和下一步。']
  if (/活动管理后台/.test(request))
    return ['管理活动信息、参与名单和报名状态。', '可新增参与者并筛选状态，人数统计同步更新。']
  if (/活动落地页|活动页|邀请函/.test(request))
    return ['展示活动亮点、时间、参与方式和入口。', '手机上能找到参与入口，点击后可查看下一步。']
  if (/报名|问卷|表单/.test(request))
    return ['提供填写、校验和提交反馈。', '缺少必填项时能定位问题，填写完整后有确认反馈。']
  if (/管理后台|仪表盘/.test(request))
    return ['展示关键指标和明细，支持搜索和筛选。', '筛选后明细同步更新，无结果时可重置条件。']
  if (/购物下单流程|购物车/.test(request))
    return ['选择商品规格和数量，核对订单。', '数量变化时总价同步更新，提交后有确认反馈。']
  if (/商品展示页/.test(request))
    return ['浏览商品和分类，打开商品详情。', '切换分类能更新结果，从详情可返回列表。']
  if (/计算器/.test(request)) return ['填写参数并展示计算结果。', '修改输入后能重新计算，无效输入有提示。']
  if (/展示页|作品集|落地页|官网/.test(request))
    return ['突出核心介绍和主要入口，分区呈现详细内容。', '桌面和手机上都能从首屏进入对应内容。']
  if (kind) return templates[kind]
  return ['围绕上述需求完成最主要的使用流程。', '能从入口走到结果，每次操作都有明确反馈。']
}

function buildPlan(prompt: string, direction: string, scene: string, hasFile: boolean, mode: Props['mode']) {
  const request = [prompt, direction && `【方向】${direction}`, scene && `【使用场景】${scene}`]
    .filter(Boolean)
    .join('\n')
  const [scope, test] = outline(direction || prompt, hasFile, mode)
  const text = [
    request,
    `【范围】${scope}`,
    `【交付物】${hasFile ? '可直接预览的更新版本。' : '适配手机和桌面的可交互网页。'}`,
    `【验收】${test}`,
    '【暂不做】未提出的功能扩展和第三方接入。',
  ].join('\n')
  return mode === 'freeform' && text.length > MAX_DESK_PROMPT ? request : text
}

export function Plan({ prompt, hasFile, mode, confirm, cancel }: Props) {
  const group = useId()
  const local = mode === 'local'
  const clarify = mode !== 'freeform' && !hasFile && shouldClarify(prompt) ? directions(prompt, local) : null
  const [ask, setAsking] = useState(true)
  const asking = ask ? clarify : null
  const [choice, setChoice] = useState('')
  const [other, setOther] = useState('')
  const [scene, setScene] = useState('')
  const [edit, setEdit] = useState<{ original: string; text: string }>()
  const direction = choice === '其他' ? other.trim() : choice
  const original = buildPlan(prompt.trim(), direction, scene.trim(), hasFile, mode)
  const text = edit?.original === original ? edit.text : original
  const tooLong = text.length > MAX_DESK_PROMPT
  const needsModel = local && !hasFile && !asking && !tooLong && !classify(text)

  return (
    <section className="plan" aria-label="构建计划">
      <div className="plan-author">
        <span>
          <ClipboardList />
        </span>
        Mike <small>团队领导</small>
        <small>本地整理</small>
      </div>
      <div className="plan-card">
        {asking ? (
          <>
            <fieldset>
              <legend>{asking.question}</legend>
              {[...asking.choices, '其他'].map((item) => (
                <label key={item} className="plan-option">
                  <input
                    type="radio"
                    name={group}
                    value={item}
                    checked={choice === item}
                    onChange={() => setChoice(item)}
                  />
                  {item}
                </label>
              ))}
            </fieldset>
            {choice === '其他' && (
              <input
                className="plan-input"
                aria-label="其他方向"
                placeholder="想要哪种体验？"
                value={other}
                maxLength={120}
                onChange={(e) => setOther(e.target.value)}
              />
            )}
            <label className="plan-scene">
              使用场景 <span>选填</span>
              <input
                className="plan-input"
                placeholder={asking.hint}
                value={scene}
                maxLength={200}
                onChange={(e) => setScene(e.target.value)}
              />
            </label>
          </>
        ) : (
          <>
            <div className="plan-heading">
              <b>{hasFile ? '修改计划' : '构建计划'}</b>
              {clarify && (
                <button type="button" onClick={() => setAsking(true)}>
                  重新选择
                </button>
              )}
            </div>
            <p>
              {local
                ? '可以直接编辑下方内容，确认后交给本地引擎。'
                : '可以直接编辑下方内容，确认后交给工程师。'}
            </p>
            <textarea
              aria-label="编辑构建计划"
              value={text}
              onChange={(e) => setEdit({ original, text: e.target.value })}
              rows={10}
            />
            {tooLong ? (
              <small role="alert">请再删减 {text.length - MAX_DESK_PROMPT} 个字符后确认。</small>
            ) : (
              needsModel && (
                <small role="status">
                  本地模板支持{Object.values(labels).join('、')}。其他类型请先切换到 Codex 或其他模型。
                </small>
              )
            )}
          </>
        )}
        <div className="plan-actions">
          <button type="button" onClick={cancel}>
            返回修改需求
          </button>
          {asking ? (
            <button
              type="button"
              className="plan-next"
              disabled={!direction}
              onClick={() => setAsking(false)}
            >
              整理计划 <ArrowRight />
            </button>
          ) : (
            <button
              type="button"
              className="plan-next"
              aria-label="确认并构建"
              disabled={!text.trim() || tooLong}
              onClick={() => confirm(text)}
            >
              <Check /> 确认并构建
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
