// Same declarative service contract in the desktop verifier and the hosted Worker.
// Generated source is untrusted data, never server-side JavaScript or SQL.
const identifier = /^[A-Za-z][A-Za-z0-9_]{0,39}$/
const name = (s) => typeof s === 'string' && identifier.test(s) && !Object.hasOwn(Object.prototype, s)
export const object = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
function requireSpec(ok, message) {
  if (!ok) throw Error(message)
}
export function appSpec(html) {
  let spec
  for (const [, attrs, data] of html.matchAll(/<script\b([^<>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/\sid\s*=\s*["']forma-backend["']/i.test(attrs)) continue
    requireSpec(
      !spec && /\stype\s*=\s*["']application\/json["']/i.test(attrs) && data.length <= 8192,
      '请使用唯一的 <script type="application/json" id="forma-backend">，不超过 8192 字符。',
    )
    try {
      spec = JSON.parse(data)
    } catch {
      throw Error('forma-backend 必须是有效 JSON。')
    }
    requireSpec(
      object(spec) && Object.keys(spec).length > 0 && Object.keys(spec).length <= 8,
      '后端需定义 1 到 8 个集合。',
    )
    for (const [key, rule] of Object.entries(spec)) {
      requireSpec(
        name(key) &&
          object(rule) &&
          Object.keys(rule).every((k) => ['fields', 'write', 'limit', 'unique', 'onePerVisitor'].includes(k)),
        '请按约定声明集合。集合及字段用英文字母开头，最多 40 个字母、数字、下划线。',
      )
      const fields = rule.fields
      requireSpec(
        object(fields) &&
          Object.keys(fields).length >= 1 &&
          Object.keys(fields).length <= 24 &&
          Object.entries(fields).every(
            ([k, t]) => name(k) && typeof t === 'string' && /^(?:text|number|boolean)\??$/.test(t),
          ),
        '集合需要 1 到 24 个有效字段，类型为 text、number、boolean，可在类型后加 ? 表示可选。',
      )
      requireSpec(
        ['own', 'shared'].includes(rule.write) &&
          Number.isInteger(rule.limit) &&
          rule.limit > 0 &&
          rule.limit <= 100,
        '每个集合需要 write 取 own 或 shared，limit 为 1 到 100 的整数。',
      )
      requireSpec(
        rule.unique === undefined ||
          (Array.isArray(rule.unique) &&
            rule.unique.every((k) => name(k) && Object.hasOwn(fields, k) && !fields[k].endsWith('?'))),
        'unique 是必填字段名的数组，每个字段独立去重。',
      )
      requireSpec(
        rule.onePerVisitor === undefined || typeof rule.onePerVisitor === 'boolean',
        'onePerVisitor 只能是布尔值。',
      )
    }
  }
  return spec
}

export function compatible(before, after) {
  for (const [key, rule] of Object.entries(before)) {
    const next = after?.[key]
    requireSpec(
      next &&
        rule.write === next.write &&
        rule.limit === next.limit &&
        !!rule.onePerVisitor === !!next.onePerVisitor &&
        JSON.stringify([...(rule.unique ?? [])].sort()) === JSON.stringify([...(next.unique ?? [])].sort()),
      '迭代请保留已有集合、容量、权限和去重规则。',
    )
    requireSpec(
      Object.entries(rule.fields).every(([k, t]) => next.fields[k] === t) &&
        Object.entries(next.fields).every(([k, t]) => Object.hasOwn(rule.fields, k) || t.endsWith('?')),
      '保留原字段和类型，新增字段必须在类型后加 ? ，以兼容原有数据。',
    )
  }
}
export function backendIssue(html, required, before) {
  try {
    const spec = appSpec(html)
    if (!spec && (required || /\bformaDB\b/.test(html)))
      return '多人共享应用缺少 forma-backend 声明，请按后端协议实现。'
    if (spec && !/\bformaDB\b/.test(html)) return '请用 window.formaDB 读写真实云记录。'
    if (before) compatible(before, spec)
  } catch (e) {
    return e.message
  }
}
export function needsService(prompt) {
  return (
    /云端共享|云存储|云数据|共享数据|共享记录|数据共享|多人|不同浏览器|跨设备|实时同步|后端|全栈|数据库|full[- ]?stack|back[- ]?end|multi[- ]?user|shared (?:data|state)|database/i.test(
      prompt,
    ) &&
    !/(?:无需|不用|不使用|不要|不需要)(?:云端|任何|独立|云)?(?:后端|数据库|多人|联网)|纯前端|仅本地|离线单机|without (?:a )?(?:backend|database)/i.test(
      prompt,
    )
  )
}
export function serviceGuide(required) {
  return [
    required
      ? '本次必须实现真实共享后端和前端，禁止用样例或本地存储模拟共享。'
      : '仅当需求确实需要多人共享数据时启用以下后端，否则按普通单页应用交付。',
    '全栈协议：你负责设计后端 JSON 和前端。把后端写在 HTML 中，例如 <script type="application/json" id="forma-backend">{"items":{"fields":{"title":"text","done":"boolean","note":"text?"},"limit":50,"write":"own","unique":["title"],"onePerVisitor":false}}</script>。根据用户业务自行设计，不照抄示例。',
    '每个集合顶层一个英文键，fields 中有 1-24 个英文字段，类型 text（非空最多500字）、number、boolean，后缀 ? 表示可省略。每条记录最多 2 KiB。limit 必填 1-100。持链接者均可读和新增，write 为 own 仅作者浏览器可改删自己的记录，shared 允许共同修改。unique 可选数组，每个必填字段分别唯一。onePerVisitor 可选，true 表示同一浏览器最多有一条。服务器强制执行。迭代必须保留旧集合、字段和约束，只可添加可选字段或新集合。',
    '工作台在运行时提供 window.formaDB，切勿自行定义、引入脚本或使用 fetch。每行形如 {id,version,mine,data}，字段在 row.data 内。调用 const db=window.formaDB。db.watch("items",rows=>更新列表,err=>显示错误) 首次自动读取，持续同步，返回取消监听函数（React useEffect 中清理）。db.list("items") 返回 Promise<行数组>。异步写入 await db.create("items",{title:"例",done:false})、await db.update("items",row,{done:true})、await db.remove("items",row)，后两者传入列表原行，三个写入方法都返回最新行数组。禁止自行拼接 id、密钥、链接或访问父窗口。',
    '从空列表开始，用 watch 渲染实际共享数据，写入期间防连点，处理加载、错误和冲突，只有成功才提示。不要依赖服务端以外的数据做权限判定。使用 localStorage 仅保存界面偏好。页面在 Forma 预览或分享链接中运行，不宣称离线同步。',
  ].join('\n')
}
