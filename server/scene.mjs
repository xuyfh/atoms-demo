// A scene is one coordinated request. Each provider sees the same style brief
// but only the objects needed for its own layer. Keep the combined data-URL
// budget at 212 KiB so that the web page still has 44 KiB for code.
export const sceneGuide =
  'Alex 按需生图。对于互动抽奖、开礼盒等有道具和奖品的游戏，必须调用一次 forma.generate_scene，并行生成独立的场景背景、透明道具图集、透明奖品图集，使用返回的真实图片编排游戏与动画。其他新建插画页面按需用 forma.generate_image 生成一至两张。两种方式互斥，不重复请求。纯工具、只改逻辑、用户要求不生图时不要生图。已有页面优先复用。'
export const artDirection =
  '先写 DESIGN.md，再自行拟定共用画风、光源、构图与每件物品描述。抽奖游戏未指定玩法时，提供三个同款不同色、有质感的立体道具供选择（节日礼盒可用红金、冰蓝、松绿缎带），六种辨识度高的虚拟奖品。让精致原创插画铺满一屏，避免卡片墙。构图考虑中间竖向裁切，顶部为标题留清晰空间，中心是节日视觉焦点，底部应有放道具的干净地面。标题和引导语用网页文字，有层次和良好可读性。背景按原比例自适应，避免横屏时用 fill 拉伸景物。根据实图调整占比，加接地软阴影、前后景层次。手机竖屏和高度仅 320px 的横屏都能看到并完整点击每个道具。\n' +
  '动画要由选中的道具发起。安排悬停与按压反馈，点击立即互斥锁定，收起其他道具的视觉重点。约一秒内按蓄力、跳起或开盖、金光粒子与奖品揭晓分段，结合真实的惯性和抛物线。用居中暖白圆角结果对话框展示抽中的那件奖品插图、名称和「再抽一次」。关闭或重玩回到原选项，恢复键盘焦点，不要自动消耗下一次。防止同一位置持续连点误触新弹窗的按钮或再次开奖，尤其在横屏和减少动态效果模式下，保留键盘操作。历史记录、抽奖结果和奖品插图共用同一次随机索引，逐一检查。每次开奖用独立键追加存储，打开历史时重新读取，避免不同标签页覆盖彼此的记录。奖品图与道具图均用生成的图集，不用表情符号代替。以用户明确的要求为先。\n' +
  '所有新图片用返回占位符作为 HTML img 的完整 src，每个只写一次。不得放在 CSS 或 JS 的源码中，不粘贴 base64。实际使用每一张成功素材，失败部分如实说明，确保游戏仍可玩。不得通过网络补图。'

function sheet(style, subjects, layer, name, budget) {
  const columns = subjects.length === 4 ? 2 : Math.min(3, subjects.length)
  const rows = Math.ceil(subjects.length / columns)
  const cells = [...subjects]
  if (cells.length < rows * columns) cells.push('small golden decorative star')
  const layout = Array.from(
    { length: rows },
    (_, i) =>
      'ROW ' +
      (i + 1) +
      ' left to right: ' +
      cells
        .slice(i * columns, (i + 1) * columns)
        .map((subject, j) => '[' + (j + 1) + '] ' + subject)
        .join(' | '),
  )
  const prompt = [
    'A production-ready TRANSPARENT game sprite sheet. Exactly ' +
      columns +
      ' columns by ' +
      rows +
      ' row(s) in a strict equal-cell grid, ' +
      cells.length +
      ' separate objects total. Landscape canvas in ' +
      columns +
      ':' +
      rows +
      ' ratio. One fully visible object per cell, centered with at least 10% clear padding on every side. Equal visual size, same angle and lighting. Separate silhouettes, completely transparent outer margins and wide continuous transparent horizontal and vertical gutters. No touching, no floating accessories, no lettering, no labels, no guides, no lines, no scenery, no surface, no ground or cast shadows. High-fidelity material highlights and self-shading on each object. No extra objects. Native alpha, not a rendered checkerboard.',
    'Shared art direction (apply to objects only): ' + style,
    ...layout,
  ].join('\n')
  return { name, prompt, budget: budget * 1024, layout: { layer, columns, rows } }
}

export function sceneJobs({ style, background, props, prizes }) {
  return [
    {
      name: '场景背景',
      budget: 104 * 1024,
      layout: { layer: 'background' },
      prompt: [
        'Full-bleed landscape 3:2 illustration for a responsive game stage. No typography, logo, borders, UI, prizes, interactive objects or foreground props. Center crop must also work on portrait phones. Leave breathing room above for the title and a clear grounded foreground in the lower third for objects that will be composited later.',
        'Shared art direction: ' + style,
        background,
      ].join('\n'),
    },
    sheet(style, props, 'props', '透明道具', 57),
    sheet(style, prizes, 'prizes', '奖品图集', 51),
  ]
}

export const compositionGuide =
  '请先观察实际返回的图。将每个成功的图集只用一个隐藏的原始 img 载入并设置 id，显示处通过 JS 引用该 img.src。透明图集已规整为等大正方格，按从左到右、从上到下编号。可让每个按钮内有独立的正方形 span，宽高由响应式 CSS 确定，设置 backgroundImage 为 url(原图.src)，backgroundSize 为列数×100% 行数×100%，backgroundPosition 为列号/(列数-1)×100% 行号/(行数-1)×100%（下标从 0 开始，单列或单行取 0）。奖品按实图顺序匹配名称。务必防止出现整张图集平铺，或用图片加载完成后 canvas.drawImage 精确取格。原图只嵌入一次。256 KiB 含图片，HTML 代码尽量控制在 40 KiB 内。'
