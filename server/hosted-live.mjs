import {
  bytesOf,
  checkProgress,
  expired,
  fail,
  liveAction,
  maxUpdates,
  merge,
  responseBudget,
  snapshot,
} from './live-merge.mjs'

// Save and edit use the same compare-and-swap predicate. A concurrent role
// change must invalidate a pending write, even if the document did not change.
const writable = `id=? AND version=? AND clock=? AND member_epoch=? AND EXISTS (
 SELECT 1 FROM members WHERE project_id=projects.id AND user_id=? AND role IN ('owner','editor')
)`
const inlineLimit = 4096
const conflict = () => fail(409, '其他成员刚刚更新了项目，请同步后再保存。')
async function readObject(bucket, key) {
  const object = await bucket.get(key)
  if (!object) return null
  // Response.text() may discard a leading UTF-8 BOM from the original upload.
  if (object.arrayBuffer)
    return new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }).decode(await object.arrayBuffer())
  return object.text()
}

async function history(db, bucket, id, base, head) {
  const updates = []
  if (head === base) return { updates, size: 0 }
  if (head - base > maxUpdates) expired()
  const { results } = await db
    .prepare(
      `SELECT clock,payload,object_key,bytes FROM live_batches
    WHERE project_id=? AND clock>? AND clock<=? ORDER BY clock`,
    )
    .bind(id, base, head)
    .all()
  let size = 0,
    downloads = 0
  for (const batch of results) {
    size += batch.bytes + 1
    if (batch.object_key) downloads++
    // Leave headroom for the draft fetch, auth queries and D1 commit.
    if (size > responseBudget || downloads > 32) expired()
  }
  for (const batch of results) {
    const payload = batch.payload ?? (await readObject(bucket, batch.object_key))
    if (!payload) expired()
    const changes = JSON.parse(payload)
    const start = batch.clock - changes.length
    if (start > base + updates.length) expired()
    // The caller may already have received the first edits in this batch.
    for (let index = Math.max(0, base - start); index < changes.length; index++) updates.push(changes[index])
  }
  if (updates.length !== head - base) expired()
  return { updates, size }
}

async function save(db, body, userId, guard, html) {
  const { name } = snapshot({ html, name: body.name })
  const now = Date.now()
  const [insert, update] = await db.batch([
    db
      .prepare(
        `INSERT INTO versions (project_id,version,name,object_key,author_id,updated)
      SELECT id,version+1,?,draft_key,?,? FROM projects WHERE ` + writable,
      )
      .bind(name, userId, now, ...guard),
    db
      .prepare(
        'UPDATE projects SET version=version+1, saved_clock=clock, name=?, updated=? WHERE ' + writable,
      )
      .bind(name, now, ...guard),
  ])
  if (!insert.meta.changes || !update.meta.changes) conflict()
  return { name, version: body.version + 1, savedClock: body.clock }
}

async function edit(db, bucket, id, guard, clock, accepted, nextHtml) {
  const key = 'live/' + id + '/' + crypto.randomUUID()
  const payload = JSON.stringify(accepted)
  const bytes = bytesOf(payload)
  const logKey = bytes > inlineLimit ? key + '.json' : null
  const staged = logKey ? [key, logKey] : [key]
  try {
    await bucket.put(key, nextHtml)
    if (logKey) await bucket.put(logKey, payload)
  } catch (error) {
    await bucket.delete(staged).catch(() => {})
    throw error
  }
  // Only the successful writer can match this fresh random object key.
  // A transport failure during batch() has an unknown commit outcome and
  // must not cause deletion of potentially committed content.
  const [update] = await db.batch([
    db.prepare('UPDATE projects SET clock=?,draft_key=? WHERE ' + writable).bind(clock, key, ...guard),
    db
      .prepare(
        `INSERT INTO live_batches(project_id,clock,payload,object_key,bytes)
      SELECT id,clock,?,?,? FROM projects WHERE id=? AND draft_key=?`,
      )
      .bind(logKey ? null : payload, logKey, bytes, id, key),
  ])
  if (update.meta.changes) return true
  await bucket.delete(staged).catch(() => {})
  return false
}

export async function hostedLive(ctx) {
  const action = liveAction(ctx)
  if (!action) return
  const {
    db,
    bucket,
    user,
    body,
    parts: [, id],
  } = ctx
  const current = db
    .prepare(
      `SELECT p.version,p.name,p.clock,p.saved_clock AS savedClock,
    p.draft_key,p.member_epoch,m.role FROM projects p JOIN members m ON m.project_id=p.id
    WHERE p.id=? AND m.user_id=?`,
    )
    .bind(id, user.id)
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await current.first()
    if (!row) fail(403, '你没有访问该项目的权限。')
    const { draft_key, member_epoch, role, ...state } = row
    if (action !== 'load') checkProgress(state, body, action === 'save')
    if (action === 'changes' && !body.updates.length) {
      const { updates } = await history(db, bucket, id, body.clock, state.clock)
      return { ...state, updates }
    }
    if (action !== 'load' && role !== 'owner' && role !== 'editor') fail(403, '你没有修改项目的权限。')
    const html = await readObject(bucket, draft_key)
    if (html === null) {
      // The previous draft may have been superseded between the two reads.
      if ((await current.first())?.draft_key !== draft_key) continue
      fail(503, '当前文稿暂时无法读取。')
    }
    if (action === 'load') return { ...state, html }
    const guard = [id, state.version, state.clock, member_epoch, user.id]
    if (action === 'save') return save(db, body, user.id, guard, html)
    const { updates, size } = await history(db, bucket, id, body.clock, state.clock)
    const { accepted, nextHtml } = merge(html, updates, size, body.updates, user.id)
    if (!accepted.length) return { ...state, updates }
    const clock = state.clock + accepted.length
    if (!(await edit(db, bucket, id, guard, clock, accepted, nextHtml))) continue
    // Saved snapshots reference their draft keys forever. Only a superseded,
    // unsaved draft produced by this module can be safely discarded here.
    if (state.savedClock !== state.clock && draft_key.startsWith('live/' + id + '/'))
      await bucket.delete(draft_key).catch(() => {})
    return { ...state, clock, updates: updates.concat(accepted) }
  }
  conflict()
}
