import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { MAX_HTML } from '../src/limits.mjs'

const limit = MAX_HTML + 65536
const branch = 'forma-shares'
const ref = 'refs/heads/' + branch
const identity = { name: 'Forma Studio', email: 'forma-studio@users.noreply.github.com' }
const validCommit = (value) => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value)

// Use the local gh login. Neither GitHub credentials nor the browser's decryption
// key belong in the request, the process arguments or the viewer's fetch URL.
function github(path, method, body, signal) {
  signal.throwIfAborted()
  const args = ['api', '--hostname', 'github.com', '--method', method, 'repos/xuyfh/atoms-demo/' + path]
  if (body) args.push('--input', '-', '-H', 'Content-Type: application/json')
  return new Promise((resolve, reject) => {
    const child = execFile('gh', args, { signal, windowsHide: true }, (error, stdout) => {
      if (error) return reject(error)
      try {
        resolve(JSON.parse(stdout))
      } catch {
        reject(Error('无法确认 GitHub 返回的提交。'))
      }
    })
    child.stdin.on('error', reject)
    child.stdin.end(body ? JSON.stringify(body) : undefined)
  })
}

export async function githubStore(bytes, signal, api = github) {
  const id = randomBytes(16).toString('hex')
  const path = 'objects/' + id + '.bin'
  const commit = { message: 'chore: publish encrypted app snapshot', author: identity, committer: identity }
  const call = (path, method = 'GET', body) => api(path, method, body, signal)
  const refs = await call('git/matching-refs/heads/' + branch)
  if (!Array.isArray(refs)) throw Error('无法检查发布分支。')
  const content = bytes.toString('base64')
  if (refs.some((entry) => entry.ref === ref)) {
    // Omitting sha makes PUT a create-only operation. Existing links are
    // pinned to their original commit even as more snapshots are appended.
    const saved = await call('contents/' + path, 'PUT', { ...commit, branch, content })
    if (!validCommit(saved.commit?.sha)) throw Error('无法确认发布。')
    return { id, commit: saved.commit.sha }
  }

  // Create an orphan branch containing only the encrypted snapshot. If
  // another publisher wins the race, creating the ref fails without replacing it.
  const blob = await call('git/blobs', 'POST', { content, encoding: 'base64' })
  if (!validCommit(blob.sha)) throw Error('无法确认上传。')
  const tree = await call('git/trees', 'POST', {
    tree: [{ path, mode: '100644', type: 'blob', sha: blob.sha }],
  })
  if (!validCommit(tree.sha)) throw Error('无法确认文件。')
  const root = await call('git/commits', 'POST', { ...commit, tree: tree.sha, parents: [] })
  if (!validCommit(root.sha)) throw Error('无法确认提交。')
  const saved = await call('git/refs', 'POST', { ref, sha: root.sha })
  if (saved.ref !== ref || saved.object?.sha !== root.sha) throw Error('无法确认发布分支。')
  return { id, commit: root.sha }
}

function local({ socket, headers }) {
  return (
    socket.localAddress === '127.0.0.1' &&
    socket.remoteAddress === '127.0.0.1' &&
    headers.host === '127.0.0.1:' + socket.localPort &&
    headers.origin === 'http://' + headers.host &&
    headers['sec-fetch-site'] === 'same-origin' &&
    !Object.keys(headers).some((key) => /^(?:forwarded$|x-forwarded-|via$|x-real-ip$)/.test(key))
  )
}

let publishing = false

export async function handleShare(req, res, store = githubStore) {
  if (req.url !== '/api/share') return false
  function send(status, data) {
    if (!req.complete) req.resume()
    if (!res.destroyed && !res.writableEnded) {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(JSON.stringify(data))
    }
    return true
  }

  if (req.method !== 'POST') return send(405, { error: '请用 POST 发布作品。' })
  if (!local(req)) return send(403, { error: '请从本机 Codex 工作台发布。' })
  if (req.headers['content-type']?.toLowerCase() !== 'application/octet-stream')
    return send(415, { error: '请提交加密的作品文件。' })
  const oversized = { error: '发布文件过大，请精简作品。' }
  if (Number(req.headers['content-length']) > limit) return send(413, oversized)
  if (publishing) return send(429, { error: '另一份作品正在发布，请稍后重试。' })

  publishing = true
  const client = new AbortController()
  const deadline = AbortSignal.timeout(120_000)
  const signal = AbortSignal.any([client.signal, deadline])
  const cancel = () => client.abort()
  const timeout = () => {
    if (!req.complete) req.destroy()
  }
  res.once('close', cancel)
  deadline.addEventListener('abort', timeout, { once: true })
  try {
    const chunks = []
    let size = 0
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length
      if (size > limit) return send(413, oversized)
      chunks.push(chunk)
    }
    // The encrypted packet contains at least an IV, one byte and a GCM tag.
    if (size <= 12 + 16) return send(400, { error: '加密作品不完整，请重试。' })
    signal.throwIfAborted()
    const { id, commit } = await store(Buffer.concat(chunks, size), signal)
    signal.throwIfAborted()
    if (!/^[0-9a-f]{32}$/.test(id) || !validCommit(commit)) throw Error('无法确认发布地址。')
    return send(200, { id, commit })
  } catch (error) {
    if (deadline.aborted) return send(504, { error: '发布超时，请检查网络后重试。' })
    if (error.code === 'ENOENT') return send(503, { error: '请先在本机安装并登录 GitHub CLI。' })
    return send(502, { error: '发布失败，请检查本机 GitHub CLI 登录、仓库写入权限和网络。' })
  } finally {
    publishing = false
    res.off('close', cancel)
    deadline.removeEventListener('abort', timeout)
  }
}
