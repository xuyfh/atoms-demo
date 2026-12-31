import { appSpec, compatible, object } from './app-contract.mjs'

const pageKey = (ticket) => 'applications/' + ticket + '.html'
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const utf8 = new TextEncoder()

// The verified job's session and parent digest establish the database lineage.
// Neither the guest nor the generated page chooses a service or a bucket key.
export async function prepareRelease({ sql, env, id, html, digest, assigned, owner, now }) {
  const spec = appSpec(html)
  if (!spec) return
  const job = await sql(
    'SELECT session_id,previous FROM desk_jobs WHERE team=1 AND ' + assigned,
    id,
    now,
    owner,
    now,
  ).first()
  if (!job) return
  const parent =
    job.previous &&
    (await sql(
      'SELECT family,spec FROM app_releases WHERE session_id=? AND digest=? ORDER BY seq DESC LIMIT 1',
      job.session_id,
      job.previous,
    ).first())
  if (parent) compatible(JSON.parse(parent.spec), spec)
  const family = parent?.family ?? crypto.randomUUID(),
    ticket = crypto.randomUUID()
  // Do not silently roll an older schema over a newer revision or another branch.
  if (parent) {
    const latest = await sql(
      'SELECT spec FROM app_releases WHERE family=? ORDER BY seq DESC LIMIT 1',
      family,
    ).first()
    compatible(JSON.parse(latest.spec), spec)
  }
  await env.BUCKET.put(pageKey(ticket), utf8.encode(html))
  return {
    statement: sql(
      "INSERT INTO app_releases(ticket,family,job,session_id,digest,spec,created) SELECT ?,?,id,session_id,?,?,? FROM desk_jobs WHERE id=? AND phase='done' AND digest=?",
      ticket,
      family,
      digest,
      JSON.stringify(spec),
      now,
      id,
      btoa(String.fromCharCode(...digest.match(/../g).map((x) => parseInt(x, 16)))),
    ),
    discard: () => env.BUCKET.delete(pageKey(ticket)),
  }
}

function validate(rule, fields, fail) {
  const shape = rule.fields
  const data = {}
  for (const key of Object.keys(fields)) if (!Object.hasOwn(shape, key)) fail(400, '字段未声明。')
  for (const [field, type] of Object.entries(shape)) {
    if (!Object.hasOwn(fields, field)) {
      if (type.endsWith('?')) continue
      fail(400, '请填写所有必填项。')
    }
    const value = fields[field]
    switch (type.replace(/\?$/, '')) {
      case 'text':
        if (
          typeof value !== 'string' ||
          !value.trim() ||
          value.length > 500 ||
          !value.isWellFormed() ||
          value.includes('\0')
        )
          fail(400, '请填写 1 到 500 字的文本。')
        data[field] = value.trim()
        break
      case 'number':
        if (!Number.isFinite(value)) fail(400, '请输入有效数字。')
        data[field] = value
        break
      case 'boolean':
        if (typeof value !== 'boolean') fail(400, '需要布尔值。')
        data[field] = value
    }
  }
  if (utf8.encode(JSON.stringify(data)).length > 2048) fail(413, '单条记录不能超过 2 KiB。')
  return data
}

// Only bound values are passed to SQL. An optimistic compare-and-swap covers
// membership, capacity and uniqueness together, including simultaneous inserts.
export async function appRequest(ticket, body, request, env, fail) {
  const { action, name, id, version } = body
  const db = env.DB
  const app = await db.prepare('SELECT family,digest FROM app_releases WHERE ticket=?').bind(ticket).first()
  if (!app) fail(404, '应用不存在或链接有误。')
  if (action === 'page') {
    const file = await env.BUCKET.get(pageKey(ticket))
    if (!file) fail(404, '应用文件不可用。')
    return { html: await file.text(), digest: app.digest }
  }
  const visitor = request.headers.get('x-forma-visitor')
  if (!uuid.test(visitor ?? '')) fail(401, '请从工作台或应用链接进入。')
  const owner = btoa(
    String.fromCharCode(
      ...new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(app.family + visitor))),
    ),
  )
  if (!['list', 'create', 'update', 'remove'].includes(action) || typeof name !== 'string')
    fail(400, '数据操作无效。')
  const latest = await db
    .prepare('SELECT spec FROM app_releases WHERE family=? ORDER BY seq DESC LIMIT 1')
    .bind(app.family)
    .first()
  const schema = JSON.parse(latest.spec)
  if (!Object.hasOwn(schema, name)) fail(404, '集合不存在。')
  const rule = schema[name]
  const result = (rows) => ({
    rows: rows.map(({ owner: author, ...row }) => ({ ...row, mine: author === owner })),
  })
  for (let attempt = 0; attempt < 4; attempt++) {
    const prior = await db
      .prepare('SELECT revision,records FROM app_collections WHERE family=? AND name=?')
      .bind(app.family, name)
      .first()
    const rows = prior ? JSON.parse(prior.records) : []
    if (action === 'list') return result(rows)
    const index = rows.findIndex((r) => r.id === id)
    const row = rows[index]
    if (action === 'create') {
      if (rule.onePerVisitor && rows.some((r) => r.owner === owner)) fail(409, '本浏览器已提交过记录。')
      if (rows.length >= rule.limit) fail(409, '名额已满或记录已达上限。')
    } else {
      if (!row) fail(404, '记录已删除，请刷新。')
      if (rule.write === 'own' && row.owner !== owner) fail(403, '只能修改自己提交的记录。')
      if (version !== row.version) fail(409, '记录已更新，请核对后重试。')
    }
    if (action === 'remove') rows.splice(index, 1)
    else {
      if (!object(body.data)) fail(400, '请提交记录字段。')
      const data = validate(rule, action === 'create' ? body.data : { ...row.data, ...body.data }, fail)
      for (const field of rule.unique ?? [])
        if (rows.some((r) => (action === 'create' || r.id !== id) && r.data[field] === data[field]))
          fail(409, '该值已被使用，请勿重复提交。')
      if (action === 'create') rows.push({ id: crypto.randomUUID(), version: 1, data, owner })
      else rows[index] = { ...row, version: row.version + 1, data }
    }
    const revision = prior?.revision ?? 0
    const saved = await db
      .prepare(
        'INSERT INTO app_collections(family,name,revision,records,updated) VALUES(?,?,?,?,?) ON CONFLICT(family,name) DO UPDATE SET revision=excluded.revision,records=excluded.records,updated=excluded.updated WHERE revision=? RETURNING revision',
      )
      .bind(app.family, name, revision + 1, JSON.stringify(rows), Date.now(), revision)
      .first()
    if (saved) return result(rows)
  }
  fail(409, '多人同时提交，请重试。')
}
