import { readFileSync } from 'node:fs'
import { dataPlan } from './data-contract.mjs'

const schema = readFileSync(new URL('../drizzle/0002_collections.sql', import.meta.url), 'utf8')

export function createData(db, { broadcast }) {
  db.exec(schema)
  return function route(ctx) {
    const plan = dataPlan(ctx)
    if (!plan) return
    db.exec(plan.read ? 'BEGIN' : 'BEGIN IMMEDIATE')
    let result
    try {
      const rows = plan.statements.map(({ sql, args }) => db.prepare(sql).all(...args))
      result = plan.complete(rows)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    if (!plan.read) broadcast(plan.project, { type: 'data' })
    return result
  }
}
