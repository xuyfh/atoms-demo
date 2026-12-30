import { MAX_HTML, PAGE_LIMIT_LABEL } from '../src/limits.mjs'

// Reserve room for code and three high-quality transparent sheets. Only
// the final PNG uses the large budget, never the model's tool response.
const spriteKiB = 256
const panoramaBudget = MAX_HTML - (3 * spriteKiB + 256) * 1024
export const sceneGuide =
  'Alex 按需生图。对于互动抽奖、开礼盒等有道具和奖品的游戏，必须调用一次 forma.generate_scene，并行生成独立的场景背景、透明道具图集、透明奖品图集，使用返回的真实图片编排游戏与动画。其中圣诞互动抽奖、开礼盒和拆盲盒游戏须指定 parts="separate-lids"，让盒身、盒盖分别生图，后台会在背景生成后再并行向左、向右扩图，合成清晰全景。共六次生图，交付四张素材。要求 Alex 使用两张独立图集自动拼合并设计真实开盖运动。其他新建插画页面按需用 forma.generate_image 生成一至两张。两种方式互斥，不重复请求。纯工具、只改逻辑、用户要求不生图时不要生图。已有页面优先复用。'
export const artDirection =
  '先写 DESIGN.md，再自行拟定共用画风、光源、构图与每件物品描述。抽奖游戏未指定玩法时，提供三个同款不同色、有质感的立体道具供选择（节日礼盒可用红金、冰蓝、松绿缎带），六种辨识度高的虚拟奖品。让精致原创插画铺满一屏，避免卡片墙。构图考虑中间竖向裁切，顶部为标题留清晰空间，中心是节日视觉焦点，底部应有放道具的干净地面。标题和引导语用网页文字，有层次和良好可读性。背景按原比例自适应，避免横屏时用 fill 拉伸景物。根据实图调整占比，加接地软阴影、前后景层次。手机竖屏和高度仅 320px 的横屏都能看到并完整点击每个道具。严格核对手机 320、375、390 像素三种视口的边界，给整排礼盒预留两侧安全边距和缩放余量，三盒宽度总和加间距不超过视口 92%。接地阴影的伪元素必须在各自按钮水平边界之内，用百分比正内缩和径向渐变，禁止负左右定位。动画与粒子全部包含在铺满视口的独立舞台层中，由舞台 overflow:clip 约束，避免撑大根页面。礼盒自身不要裁掉飞起的盖子。交付时检查页面 scrollWidth 不超过视口，礼盒及阴影完整可见。\n' +
  '动画要由选中的道具发起。安排悬停与按压反馈，点击立即互斥锁定，收起其他道具的视觉重点。约一秒内按蓄力、跳起或开盖、金光粒子与奖品揭晓分段，结合真实的惯性和抛物线。用居中暖白圆角结果对话框展示抽中的那件奖品插图、名称和「再抽一次」。关闭或重玩回到原选项，恢复键盘焦点，不要自动消耗下一次。防止同一位置持续连点误触新弹窗的按钮或再次开奖，尤其在横屏和减少动态效果模式下，保留键盘操作。历史记录、抽奖结果和奖品插图共用同一次随机索引，逐一检查。每次开奖用独立键追加存储，打开历史时重新读取，避免不同标签页覆盖彼此的记录。奖品图与道具图均用生成的图集，不用表情符号代替。以用户明确的要求为先。\n' +
  '礼盒场景以 parts="separate-lids" 调用，props 从左到右仅写三套统一配色、同色盖和盒身共用的材质纹样、竖向缎带颜色。道具须是真正可分离的两层。闭合时盖子盖住盒身上口，绝不露缝。保持盒身落地，选中后盖子独立起跳、沿弧线飞起并倾转，暖光与抽中的实物奖品自开口向上飞出，清晰停留片刻再切换结果弹窗。其余礼盒退场或弱化。自己编排流畅自然的动作、缓动、粒子和落影，确保重玩完全复位。\n' +
  '背景不可横向拉伸，横竖屏保持图像原始宽高比。窄屏等比 cover 居中，开盒游戏自动提供向左右延伸的 32:9 高清无损 PNG 全景背景，请用单独的可见 img 元素直接展示这张背景原图，写明 alt，使用 CSS 定位。页面会自动在首次打开时渐进加载高清图。背景独立于游戏交互逻辑，不要等待背景下载才绑定礼盒或启动界面，不要将背景复制到 CSS 或画布。所有屏幕使用同一张图片铺满视口，object-fit:cover;object-position:50% 50%，宽屏自动展示更多左右景物，禁止虚化、重复、镜像、渐隐两侧或另加背景层。保持画面通透清晰，中央主树从星顶到地面完整。圣诞场景可在近景点缀极少量轻盈的动态飘雪，尊重减少动态效果设置。\n' +
  '所有新图片用返回占位符作为 HTML img 的完整 src，每个只写一次。不得放在 CSS 或 JS 的源码中，不粘贴 base64。实际使用每一张成功素材，失败部分如实说明，确保游戏仍可玩。不得通过网络补图。'

const parts = {
  boxes:
    'BOTTOM HALF ONLY. Draw ONLY the empty, lidless, OPEN lower containers of the gifts. Each is a squat rectangular open box with a horizontal top edge and a shallow visible dark inset opening (about 10% of width). Front wall height about 62% of its width. One centered vertical satin stripe, 18% of box width, down the face. Absolutely NO cover, NO detachable lid, NO bow, no handles, nothing inside, no objects above the rim.',
  lids: 'TOP HALF ONLY. ONLY thin removable gift-box LIDS with satin bows. Each item is a wide, shallow, flat horizontal rectangular cap with a tall luxuriant bow fixed to its top centre, fully attached to the cap. The front lip is 16% of the width, one centered vertical ribbon stripe 18% of width. Overall silhouette including bow is about twice as wide as tall. Flat straight horizontal bottom edge, NO dangling tails below the lid. No box bodies, NO tall lower containers, no complete presents.',
}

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
    ...(parts[layer]
      ? [
          'These are only individual parts for a 2D game, one per cell. Use the following shared palettes strictly in order. Identical straight-on FRONT orthographic view with a subtle 7 degree downward camera tilt. Symmetrical. No rotation, no visible side faces, no isometric view. Rounded corners, rich realistic materials and fine highlights. Each horizontal edge parallel to the canvas edge.',
          parts[layer],
        ]
      : []),
    ...layout,
  ].join('\n')
  return { name, prompt, budget: budget * 1024, layout: { layer, columns, rows } }
}

export function sceneJobs({ style, background, props, prizes, parts }) {
  const split = parts === 'separate-lids'
  const foreground = split
    ? [
        sheet(style, props, 'boxes', '礼盒盒身', spriteKiB),
        sheet(style, props, 'lids', '独立盒盖', spriteKiB),
      ]
    : [sheet(style, props, 'props', '透明道具', 57)]
  return [
    {
      name: '场景背景',
      panorama: split ? style : undefined,
      budget: split ? panoramaBudget : 104 * 1024,
      layout: { layer: 'background' },
      prompt: [
        'Full-bleed cinematic landscape 16:9 illustration for a responsive game stage. No typography, logo, borders, UI, prizes, interactive objects or foreground props. Center crop must also work on portrait phones. Keep a wide, quiet, dark sky in the top 30% for the title, the central subject in the middle third, an unobstructed clear grounded foreground in the lower third for objects that will be composited later.',
        ...(split
          ? [
              'This is the central 16:9 master of a wider panorama. Both edges must be sharp, naturally extendable scenery, with breathing room at the margins. No foreground frames, no cropped large objects at the edges, no vignette or bokeh.',
            ]
          : []),
        'Shared art direction: ' + style,
        background,
      ].join('\n'),
    },
    ...foreground,
    sheet(style, prizes, 'prizes', '奖品图集', split ? spriteKiB : 51),
  ]
}

export const compositionGuide =
  '请先观察实际返回的图。将每个成功的图集只用一个隐藏的原始 img 载入并设置 id，显示处通过 JS 引用该 img.src。透明图集已规整为等大正方格，按从左到右、从上到下编号。可让每个按钮内有独立的正方形 span，宽高由响应式 CSS 确定，设置 backgroundImage 为 url(原图.src)，backgroundSize 为列数×100% 行数×100%，backgroundPosition 为列号/(列数-1)×100% 行号/(行数-1)×100%（下标从 0 开始，单列或单行取 0）。奖品按实图顺序匹配名称。务必防止出现整张图集平铺，或用图片加载完成后 canvas.drawImage 精确取格。原图只嵌入一次。含图总大小上限 ' +
  PAGE_LIMIT_LABEL +
  '，保持代码简洁。'

// All geometry is relative to the sprite's square cell. Match visible widths,
// not sheet dimensions, and reserve a small overlap to hide the open rim.
export function pairPlacement(body, lid) {
  const lip = 1.086
  const h = body.height / body.width
  const top = (lip * lid.height) / lid.width
  const overlap = Math.min(0.148, h * 0.28, top * 0.36)
  const width = Math.min(0.81, 0.91 / (h + top - overlap))
  const rim = 0.95 - h * width
  const css = (frame, visibleWidth, y) => {
    const size = visibleWidth / frame.width
    const x = 0.5 - (frame.x + frame.width / 2) * size
    return [x, y - frame.y * size, size].map((v) => Math.round(v * 10000) / 100)
  }
  return {
    box: css(body, width, rim),
    lid: css(lid, width * lip, rim - (top - overlap) * width),
    rim: Math.round(rim * 10000) / 100,
  }
}

export function pairGuide({ boxes, lids }) {
  if (!boxes || !lids || boxes.length !== lids.length) return ''
  const placements = boxes.map((box, i) => pairPlacement(box, lids[i]))
  return (
    '\n已自动测量两套图集透明边界，按索引配对。请直接采用以下定位数据。每只礼盒是独立正方形按钮（position:relative，padding:0，overflow:visible），box 盒身、lid 盒盖分别是两个绝对定位正方形图格，盖在上面，各自只显示第 i 格。数组三项依次为 CSS left%、top%、width%，height 与 width 相同，无额外平移；rim 为开口高度占按钮的百分比，奖品从此处出现。闭合时图格按这些参数叠放，开盖时仅在 lid 上叠加独立的位移和旋转，确保飞起路径不被裁切。数据从左到右：' +
    JSON.stringify(placements)
  )
}
