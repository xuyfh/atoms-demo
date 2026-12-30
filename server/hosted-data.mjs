import { dataPlan } from './data-contract.mjs'

export async function hostedData(ctx) {
  const plan = dataPlan(ctx, true)
  if (!plan) return
  const batch = plan.statements.map(({ sql, args }) => ctx.db.prepare(sql).bind(...args))
  const responses = await ctx.db.batch(batch)
  return plan.complete(responses.map((response) => response.results))
}
