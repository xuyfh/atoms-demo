import { handleApi } from '../server/api.mjs'

export default async function generate(req, res) {
  await handleApi(req, res)
}
