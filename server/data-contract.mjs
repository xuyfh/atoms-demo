// Shared by the synchronous local SQLite transaction and the hosted D1 batch.
// Bound a single page to 25 × 64 KiB of JSON plus the row metadata.
const pageSize = 25
const maxRecord = 64 * 1024
const fields = 'id, payload, version, updated, author'
const list = `SELECT id, name, version, updated,
    (SELECT count(*) FROM data_records WHERE collection_id=c.id) AS count
    FROM data_collections AS c WHERE project_id=?`

function fail(status, message) {
  throw Object.assign(Error(message), { status })
}
function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function serialize(value) {
  if (!object(value)) fail(400, '记录必须是一个 JSON 对象。')
  let text
  try {
    text = JSON.stringify(value, (_, item) => {
      if (typeof item === 'number' && !Number.isFinite(item)) throw Error()
      return item
    })
  } catch {
    fail(400, '记录无法保存，请检查数字和嵌套层级。')
  }
  if (new TextEncoder().encode(text).length > maxRecord) fail(413, '单条记录不能超过 64 KiB。')
  return text
}
function decode({ payload, seq, ...record }) {
  return { ...record, value: JSON.parse(payload) }
}
function paging({ q = '', cursor = Number.MAX_SAFE_INTEGER }) {
  if (
    typeof q !== 'string' ||
    q.length > 256 ||
    /\p{Cc}/u.test(q) ||
    !Number.isSafeInteger(cursor) ||
    cursor <= 0
  )
    fail(400, '搜索条件或分页位置无效。')
  return [cursor, q, q, pageSize + 1]
}
function collectionName(input) {
  const name = typeof input === 'string' ? input.trim() : ''
  if (!name || name.length > 64 || /\p{Cc}/u.test(name) || !name.isWellFormed())
    fail(400, '请填写 1 到 64 字的集合名称，不含控制字符。')
  return name
}

function operation(method, id, row) {
  if (id === undefined) {
    if (method === 'GET') return 'collections'
    if (method === 'POST') return 'create'
  } else if (row === undefined) {
    if (method === 'GET') return 'page'
    if (method === 'POST') return 'insert'
    if (method === 'PATCH') return 'rename'
    if (method === 'DELETE') return 'drop'
  } else {
    if (row === 'query' && method === 'POST') return 'page'
    if (method === 'GET') return 'record'
    if (method === 'PATCH') return 'edit'
    if (method === 'DELETE') return 'remove'
  }
  fail(405, '此操作不适用于当前数据接口。')
}

export function dataPlan({ method, parts, body, user, role }, hosted = false) {
  const [root, project, area, id, row] = parts
  if (root !== 'projects' || !project || area !== 'data') return
  if (!user) fail(401, '请先登录。')
  if (parts.length > 5) fail(404, '找不到此数据接口。')
  const action = operation(method, id, row)
  const read = ['collections', 'record', 'page'].includes(action)
  const roles = read ? ['owner', 'editor', 'viewer'] : action === 'drop' ? ['owner'] : ['owner', 'editor']
  if (!roles.includes(role)) fail(403, '当前账号无权进行此操作。')
  if (method !== 'GET' && !object(body)) fail(400, '请提交 JSON 对象。')
  const time = Date.now()
  const cid = action === 'create' ? crypto.randomUUID() : id
  const rid = action === 'insert' ? crypto.randomUUID() : row
  const name = action === 'create' || action === 'rename' ? collectionName(body.name) : undefined
  const existingRow = action === 'record' || action === 'edit' || action === 'remove'
  const rowMutation = action === 'insert' || action === 'edit' || action === 'remove'
  const checks = []
  function requireRow(sql, args, status, message) {
    checks.push({ sql, args, status, message })
  }
  // The local request already has a synchronous membership check. In a Worker
  // the role may change between authentication and execution of the batch.
  if (hosted)
    requireRow(
      'EXISTS(SELECT 1 FROM members WHERE project_id=? AND user_id=? AND role IN (' +
        roles.map(() => '?').join(',') +
        '))',
      [project, user.id, ...roles],
      403,
      '你的项目权限已变更。',
    )
  if (id !== undefined)
    requireRow(
      'EXISTS(SELECT 1 FROM data_collections WHERE id=? AND project_id=?)',
      [id, project],
      404,
      '集合不存在或已被删除。',
    )
  if (existingRow)
    requireRow(
      'EXISTS(SELECT 1 FROM data_records WHERE collection_id=? AND id=?)',
      [id, row],
      404,
      '记录不存在或已被删除。',
    )
  if (!read && action !== 'create' && action !== 'insert') {
    if (!Number.isSafeInteger(body.version) || body.version < 1) fail(400, '请提供有效的版本号。')
    requireRow(
      existingRow
        ? 'EXISTS(SELECT 1 FROM data_records WHERE id=? AND version=?)'
        : 'EXISTS(SELECT 1 FROM data_collections WHERE id=? AND version=?)',
      [existingRow ? row : id, body.version],
      409,
      '其他成员已修改数据，请核对最新内容后重试。',
    )
  }
  if (name)
    requireRow(
      'NOT EXISTS(SELECT 1 FROM data_collections WHERE project_id=? AND name=? AND id<>?)',
      [project, name, cid],
      409,
      '当前项目已存在同名集合。',
    )

  const statements = []
  const add = (sql, ...args) => statements.push({ sql, args }) - 1
  const params = checks.flatMap((check) => check.args)
  const guard = checks.map((check) => check.sql).join(' AND ') || '1'
  // The first SELECT returns precise failure causes. Each write also includes
  // these conditions, since a JS exception after batch() cannot roll back SQL.
  const validation = checks.length
    ? add('SELECT ' + checks.map(({ sql }, i) => sql + ' AS ok' + i).join(','), ...params)
    : null
  const guarded = (sql, ...args) => add(sql + ' ' + guard, ...args, ...params)
  if (!read) {
    if (hosted) guarded('UPDATE projects SET data_epoch=data_epoch+1 WHERE id=? AND', project)
    // Row changes invalidate old collection deletion confirmations. The guards
    // for row operations test the row's own version, not this counter.
    if (rowMutation)
      guarded('UPDATE data_collections SET version=version+1,updated=? WHERE id=? AND', time, cid)
    switch (action) {
      case 'create':
        guarded(
          'INSERT INTO data_collections (id,project_id,name,updated) SELECT ?,?,?,? WHERE',
          cid,
          project,
          name,
          time,
        )
        break
      case 'rename':
        guarded(
          'UPDATE data_collections SET name=?,updated=?,version=version+1 WHERE id=? AND',
          name,
          time,
          cid,
        )
        break
      case 'drop':
        guarded('DELETE FROM data_collections WHERE id=? AND', cid)
        break
      case 'insert':
        guarded(
          'INSERT INTO data_records (id,collection_id,payload,author,updated) SELECT ?,?,?,?,? WHERE',
          rid,
          cid,
          serialize(body.value),
          user.name,
          time,
        )
        break
      case 'edit':
        guarded(
          'UPDATE data_records SET payload=?,author=?,updated=?,version=version+1 WHERE id=? AND',
          serialize(body.value),
          user.name,
          time,
          rid,
        )
        break
      case 'remove':
        guarded('DELETE FROM data_records WHERE id=? AND', rid)
        break
    }
  }
  // Fetch the response within the same snapshot. Version/uniqueness tests
  // above intentionally no longer hold after a successful mutation.
  const access = hosted ? checks[0] : { sql: '1', args: [] }
  const select = (sql, ...args) => add(sql + ' AND ' + access.sql, ...args, ...access.args)
  let result
  switch (action) {
    case 'collections': {
      const index = add(list + ' AND ' + guard + ' ORDER BY name,id', project, ...params)
      result = (rows) => ({ collections: rows[index] })
      break
    }
    case 'create':
    case 'rename': {
      const index = select(list + ' AND id=?', project, cid)
      result = (rows) => ({ collection: rows[index][0] })
      break
    }
    case 'page': {
      const index = guarded(list + ' AND id=? AND', project, cid)
      const data = add(
        `SELECT seq,${fields} FROM data_records WHERE collection_id=? AND ${guard}
        AND seq<? AND (?='' OR instr(lower(payload),lower(?))>0) ORDER BY seq DESC LIMIT ?`,
        cid,
        ...params,
        ...paging(method === 'GET' ? {} : body),
      )
      result = (rows) => ({
        collection: rows[index][0],
        records: rows[data].slice(0, pageSize).map(decode),
        more: rows[data].length > pageSize ? rows[data][pageSize - 1].seq : null,
      })
      break
    }
    case 'record':
    case 'edit':
    case 'insert': {
      const index = select(
        `SELECT ${fields} FROM data_records WHERE id=? AND collection_id=? AND EXISTS(SELECT 1 FROM data_collections WHERE id=? AND project_id=?)`,
        rid,
        cid,
        cid,
        project,
      )
      result = (rows) => ({ record: decode(rows[index][0]) })
      break
    }
    default:
      result = () => ({ ok: true })
  }
  return {
    statements,
    project,
    read,
    complete(rows) {
      if (validation !== null)
        checks.forEach(({ status, message }, i) => {
          if (!rows[validation][0]['ok' + i]) fail(status, message)
        })
      return result(rows)
    },
  }
}
