// Only these product decisions can enter an unattended job. The browser
// interprets wording. Both the queue and the desktop verify the same grammar.
import { fusionBrief, wantsFusion } from './fusion-brief.mjs'
const pages = [
  [/抽奖|盲盒|扭蛋|转盘|礼盒|抽签|lottery/i, '互动抽奖，包含揭晓、再玩和中奖历史'],
  [/计数|计次|累加|加一|加二|counter/i, '计数器，保存数值并支持重置'],
  [/任务|待办|看板|todo|kanban/i, '任务看板，支持新增、编辑、移动和删除任务'],
  [/习惯|签到|打卡|habit/i, '习惯打卡，支持建立习惯、连续打卡和周统计'],
  [/阅读|书单|读书/, '阅读记录，包含书单、阅读计时和进度'],
  [/番茄|专注|倒计时|计时器|timer/i, '专注计时器，支持开始、暂停、重置和已完成记录'],
  [/记账|财务|预算|账单|收支/, '个人记账，支持收支录入、分类和统计'],
  [/行程|旅行|旅游|旅程|游玩|攻略|trip/i, '旅行日程，支持按天编辑景点和行李清单'],
  [/便签|笔记|日记|备忘/, '笔记本，支持新建、编辑和检索笔记'],
  [/日历|日程|排期/, '月历，支持切换日期、新增和修改日程'],
  [/点餐|菜单|外卖/, '餐厅点单，支持分类浏览、购物车和合计'],
  [/电商|商店|购物|商城|店铺/, '商品橱窗，支持分类、收藏、购物车和数量修改'],
  [/作品集|简历|个人网站|个人主页|portfolio/i, '个人作品集，支持项目筛选、详情和收藏'],
  [/天气/, '天气仪表盘，标明使用示例数据，支持切换城市和收藏'],
  [/计算器|换算器/, '计算器，支持四则运算与计算历史'],
  [/答题|问答|测验|quiz/i, '趣味答题，支持选项反馈、得分和重玩'],
  [/消除|配对|翻牌|记忆游戏/, '原创翻牌配对游戏，支持计步、计时和最佳记录'],
  [/贪吃蛇/, '原创贪吃蛇，支持触屏和键盘，记录最高分'],
  [/活动页|落地页|官网|首页|产品页|landing page/i, '产品介绍页，带交互演示、方案切换和本地意向收藏'],
]
const options = [
  [/圣诞|christmas/i, '圣诞节主题，雪景和暖光'],
  [/新春|春节|过年/, '春节主题'],
  [/万圣节/, '万圣节主题'],
  [/生日/, '生日主题'],
  [/咖啡/, '咖啡主题'],
  [/富士山/, '富士山主题'],
  [/东京/, '东京主题'],
  [/礼盒|开盒|盒子|盲盒/, '分层礼盒和开盖动画'],
  [/扭蛋/, '扭蛋机交互'],
  [/转盘/, '旋转抽奖转盘'],
  [/烟花|礼花|彩带/, '庆祝粒子特效'],
  [/雪花|飘雪|下雪/, '飘雪特效'],
  [/动态|动效|动画/, '增加操作反馈动画'],
  [/暗色|深色|夜间|dark/i, '深色模式'],
  [/亮色|浅色|白天|light mode/i, '浅色模式'],
  [/主题切换|切换主题|切换.*模式/, '可切换明暗主题'],
  [/极简|简约|简洁/, '极简布局'],
  [/复古|怀旧/, '复古风格'],
  [/像素/, '像素画风'],
  [/科技|未来/, '科技风格'],
  [/手绘|插画/, '手绘插画风格'],
  [/渐变/, '使用渐变色'],
  [/玻璃/, '半透明玻璃效果'],
  [/黑白/, '黑白配色'],
  [/红色|红黑|红金|红绿/, '红色'],
  [/绿色|墨绿|红绿|青绿/, '绿色'],
  [/紫色|蓝紫/, '紫色'],
  [/蓝色|天蓝|深蓝|浅蓝|蓝紫/, '蓝色'],
  [/粉色|粉红/, '粉色'],
  [/橙色|橘色|橙黄/, '橙色'],
  [/黄色|橙黄/, '黄色'],
  [/金色|红金|黑金/, '金色'],
  [/黑色|黑金|红黑/, '黑色'],
  [/白色/, '白色'],
  [/卡片/, '卡片布局'],
  [/双栏|两栏|左右分栏/, '双栏布局'],
  [/移动端|手机|窄屏/, '优化移动端布局'],
  [/英文|english/i, '界面使用英文'],
  [/中文|汉语/, '界面使用简体中文'],
  [/历史|记录列表/, '加入历史记录'],
  [/统计|报表|图表/, '加入统计图表'],
  [/每周|周报|按周/, '按周汇总'],
  [/搜索|检索/, '支持搜索'],
  [/筛选|过滤/, '支持筛选'],
  [/排序/, '支持排序'],
  [/优先级/, '设置优先级'],
  [/截止|到期/, '设置截止日期'],
  [/撤销|回退/, '增加撤销操作'],
  [/拖拽|拖动/, '支持拖拽'],
  [/收藏/, '支持收藏'],
  [/分类|标签/, '支持自定义分类'],
  [/编辑|改名/, '增加编辑功能'],
  [/删除/, '增加删除操作并在删除前确认'],
  [/清空|重置|归零/, '增加重置按钮'],
  [/减一|减1|-1/, '增加减一按钮'],
  [/保持|保留|刷新|持久化|保存/, '保留已有数据及存储键'],
  [/键盘|快捷键/, '支持键盘快捷键'],
  [/再来一次|再玩一次|重新开始/, '支持重玩'],
  [/不重复|去重/, '抽奖不重复'],
  [/不限制|不限次数|无限次/, '不限次数'],
]
const numbers = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }
function quantity(value) {
  if (/^[0-9]+$/.test(value)) return Number(value)
  if (Object.hasOwn(numbers, value)) return numbers[value]
  const parts = /^([一二两三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(value)
  return parts ? (numbers[parts[1]] ?? 1) * 10 + (numbers[parts[2]] ?? 0) : NaN
}
const bounded = [
  [/(?:(?<!增)加|\+|步长(?:改为|为)?|每次增加)\s*([0-9]+|[零一二两三四五六七八九十]+)/, '每次增加', 100],
  [/([0-9]+|[零一二两三四五六七八九十]+)\s*(?:个|只|款|种)?\s*(?:礼盒|盒子|盲盒)/, '礼盒数量', 12],
  [/([0-9]+|[零一二两三四五六七八九十]+)\s*(?:份|种|个|款)?\s*奖品/, '奖品数量', 30],
  [/([0-9]+|[零一二两三四五六七八九十]+)\s*分钟/, '时长（分钟）', 180],
  [/([0-9]+|[零一二两三四五六七八九十]+)\s*[天日]/, '天数', 30],
  [/([0-9]+|[零一二两三四五六七八九十]+)\s*次(?:机会|抽奖)/, '抽奖次数', 50],
  [/(?:预算|限额)\D{0,4}([0-9]+)/, '预算', 999999],
]
const pageNames = new Set([fusionBrief, ...pages.map(([, name]) => name)])
const edits = new Set(options.map(([, name]) => name))
const separator = '；'
const update = '修改本次演示的上一版网页'

export function isDeskBrief(value, editing) {
  if (typeof value !== 'string' || !value || value.length > 640) return false
  const [page, ...parts] = value.split(separator)
  if (editing ? page !== update || parts.length === 0 : !pageNames.has(page)) return false
  if (parts.length > 16 || new Set(parts).size !== parts.length) return false
  return parts.every(
    (part) =>
      edits.has(part) ||
      bounded.some(([, name, max]) => {
        const n = Number(part.slice(name.length))
        return Number.isInteger(n) && n >= 1 && n <= max && part === name + String(n)
      }),
  )
}

export function deskBrief(input, editing) {
  const text = input.normalize('NFKC').trim().slice(0, 4000)
  const page = editing
    ? update
    : wantsFusion(text)
      ? fusionBrief
      : pages.find(([match]) => match.test(text))?.[1]
  if (!page)
    throw Error(
      '演示支持 2048 数字合并、计数器、任务看板、圣诞抽奖、阅读记录、记账、旅行、番茄钟等应用。请指定应用类型。',
    )
  const features = []
  // In a puzzle, “React + 2048” and “2 + 2” are not counter increments.
  for (const [match, name, max] of page === fusionBrief ? [] : bounded) {
    const found = match.exec(text)?.[1]
    if (!found) continue
    const number = quantity(found)
    if (!(number >= 1 && number <= max)) throw Error(name + '请填写 1 至 ' + max + ' 之间的整数。')
    features.push(name + number)
  }
  for (const [match, name] of options) if (match.test(text)) features.push(name)
  if (editing && !features.some((f) => f !== '保留已有数据及存储键'))
    throw Error('请描述可自动处理的修改，例如“改为深色模式，增加历史记录”或“按钮改为加二”。')
  const brief = [page, ...features].join(separator)
  if (!isDeskBrief(brief, editing)) throw Error('请缩小本次修改范围，分几次完成。')
  return brief
}
