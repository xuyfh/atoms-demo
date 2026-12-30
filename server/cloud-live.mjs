import {
  bytesOf,
  checkProgress,
  expired,
  fail,
  liveAction,
  maxUpdates,
  merge,
  responseBudget,
} from './live-merge.mjs'
import { commitSnapshot, writeTransaction } from './cloud-access.mjs'

export function createLive(db, { broadcast, readRevision }) {
  db.exec(`CREATE TABLE IF NOT EXISTS live_updates (
    project_id TEXT NOT NULL REFERENCES live_drafts(project_id) ON DELETE CASCADE,
    clock INTEGER NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY(project_id,clock)
  ) STRICT`)
  const metadata = db.prepare(`SELECT p.version,v.name,d.clock,d.saved_clock AS savedClock
    FROM projects p JOIN versions v ON p.id=v.project_id AND p.version=v.version
    LEFT JOIN live_drafts d ON p.id=d.project_id WHERE p.id=?`)
  const open = db.prepare('INSERT INTO live_drafts(project_id,clock,saved_clock,html) VALUES (?,0,0,?)')
  const read = db.prepare('SELECT html FROM live_drafts WHERE project_id=?')
  const since = db.prepare('SELECT payload FROM live_updates WHERE project_id=? AND clock>? ORDER BY clock')
  const append = db.prepare('INSERT INTO live_updates(project_id,clock,payload) VALUES (?,?,?)')
  const replace = db.prepare('UPDATE live_drafts SET clock=?,html=? WHERE project_id=?')
  const mark = db.prepare('UPDATE live_drafts SET saved_clock=clock WHERE project_id=?')

  function pull(id, base, head) {
    if (head - base > maxUpdates) expired()
    const updates = []
    let size = 0
    for (const { payload } of since.iterate(id, base)) {
      size += bytesOf(payload) + 1
      if (size > responseBudget) expired()
      updates.push(JSON.parse(payload))
    }
    if (updates.length !== head - base) expired()
    return { updates, size }
  }
  function sync(id, state, body, userId) {
    const { clock, updates: submitted } = body
    const { updates, size } = pull(id, clock, state.clock)
    if (!submitted.length) return { ...state, updates }

    const { nextHtml, accepted } = merge(read.get(id).html, updates, size, submitted, userId)
    if (!accepted.length) return { ...state, updates }
    let next = state.clock
    for (const change of accepted) append.run(id, ++next, JSON.stringify(change))
    replace.run(next, nextHtml, id)
    return { ...state, clock: next, updates: updates.concat(accepted) }
  }

  return function route(ctx) {
    const action = liveAction(ctx)
    if (!action) return
    const {
      parts: [, id],
      body,
      user,
    } = ctx
    let notice
    const response = writeTransaction(db, () => {
      const state = metadata.get(id)
      if (!state) fail(404, '找不到此项目。')
      if (state.clock === null) {
        const source = readRevision(id, state.version)
        if (!source) fail(404, '找不到此版本。')
        open.run(id, source.html)
        state.clock = state.savedClock = 0
      }
      if (action === 'load') return { ...state, html: read.get(id).html }
      checkProgress(state, body, action === 'save')
      if (action === 'save') {
        const revision = commitSnapshot(db, id, user.id, {
          name: body.name,
          version: body.version,
          html: read.get(id).html,
        })
        mark.run(id)
        notice = { type: 'revision', version: revision.version, userId: user.id }
        return { ...revision, savedClock: state.clock }
      }
      const result = sync(id, state, body, user.id)
      if (result.clock > state.clock) notice = { type: 'changes', clock: result.clock }
      return result
    })
    if (notice) broadcast(id, notice)
    return response
  }
}
