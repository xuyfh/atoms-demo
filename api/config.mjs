import { handleApi } from '../server/api.mjs'

export default async function config(req, res) {
  await handleApi(req, res)
}
