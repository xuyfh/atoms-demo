import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { githubStore, handleShare } from '../server/share-storage.mjs'
import { MAX_HTML } from '../src/limits.mjs'

const packet = Buffer.alloc(64, 242)
const pointer = { id: 'a'.repeat(32), commit: 'b'.repeat(40) }
const limit = MAX_HTML + 65536

async function fixture(t, store) {
  const server = createServer(async (req, res) => {
    if (!(await handleShare(req, res, store))) res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const origin = 'http://127.0.0.1:' + server.address().port
  return (headers = {}, body = packet, path = '/api/share', signal) =>
    fetch(origin + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        origin,
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/octet-stream',
        ...headers,
      },
      body,
      signal,
      duplex: 'half',
    })
}

test('local upload accepts only the same-origin binary endpoint and bounds streamed bytes', async (t) => {
  const calls = []
  const send = await fixture(t, async (bytes) => {
    calls.push(bytes)
    return { ...pointer, private: 'hidden' }
  })
  for (const headers of [
    { origin: 'null' },
    { origin: 'https://elsewhere.invalid' },
    { 'sec-fetch-site': 'none' },
    { 'sec-fetch-site': 'same-site' },
    { forwarded: 'for=127.0.0.1' },
    { 'x-forwarded-port': '80' },
    { via: 'proxy' },
  ])
    assert.equal((await send(headers)).status, 403)
  assert.equal((await send({}, undefined, '/api/share/other')).status, 404)
  assert.equal((await send({}, null)).status, 405)
  assert.equal((await send({ 'content-type': 'text/plain' })).status, 415)
  assert.equal((await send({}, Buffer.alloc(28))).status, 400)
  const overflow = async function* () {
    yield Buffer.alloc(limit)
    yield Buffer.from('x')
  }
  assert.equal((await send({}, overflow())).status, 413)
  assert.equal(calls.length, 0)
  const response = await send({}, Buffer.alloc(limit, 250))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), pointer)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(calls.length, 1)
  assert.ok(calls[0].equals(Buffer.alloc(limit, 250)))
})

test('publisher serializes writes, cancels with the browser and recovers on failure', async (t) => {
  const started = Promise.withResolvers()
  const stopped = Promise.withResolvers()
  let count = 0
  const send = await fixture(t, async (_, signal) => {
    count++
    if (count === 1) {
      started.resolve()
      await once(signal, 'abort')
      stopped.resolve()
      signal.throwIfAborted()
    }
    if (count === 2) throw Error('PRIVATE gh output')
    if (count === 3) return { id: 'invalid', commit: pointer.commit }
    return pointer
  })
  const cancel = new AbortController()
  const first = send({}, packet, '/api/share', cancel.signal)
  await started.promise
  assert.equal((await send()).status, 429)
  cancel.abort()
  await assert.rejects(first, { name: 'AbortError' })
  await stopped.promise
  const failed = await send()
  assert.equal(failed.status, 502)
  assert.doesNotMatch(await failed.text(), /PRIVATE/)
  assert.equal((await send()).status, 502)
  assert.deepEqual(await (await send()).json(), pointer)
})

test('a new branch has no parents and only an opaque file with a server-generated path', async () => {
  const signal = new AbortController().signal
  const calls = []
  const sha = pointer.commit
  const published = await githubStore(packet, signal, async (path, method, body, received) => {
    assert.equal(received, signal)
    calls.push({ path, method, body })
    if (path === 'git/matching-refs/heads/forma-shares') return [{ ref: 'refs/heads/forma-shares-backup' }]
    if (path === 'git/refs') return { ref: body.ref, object: { sha } }
    return { sha }
  })
  assert.match(published.id, /^[0-9a-f]{32}$/)
  assert.equal(published.commit, sha)
  assert.deepEqual(
    calls.map((c) => [c.method, c.path]),
    [
      ['GET', 'git/matching-refs/heads/forma-shares'],
      ['POST', 'git/blobs'],
      ['POST', 'git/trees'],
      ['POST', 'git/commits'],
      ['POST', 'git/refs'],
    ],
  )
  assert.deepEqual(calls[1].body, { content: packet.toString('base64'), encoding: 'base64' })
  assert.deepEqual(calls[2].body, {
    tree: [{ path: 'objects/' + published.id + '.bin', mode: '100644', type: 'blob', sha }],
  })
  assert.deepEqual(calls[3].body.parents, [])
  assert.deepEqual(calls[3].body.author, {
    name: 'Forma Studio',
    email: 'forma-studio@users.noreply.github.com',
  })
  assert.deepEqual(calls[3].body.committer, calls[3].body.author)
  assert.deepEqual(calls[4].body, { ref: 'refs/heads/forma-shares', sha })
})

test('existing snapshot branches only allow creation, never overwrite or redirect a failed write', async () => {
  const signal = new AbortController().signal
  const calls = []
  const api = async (path, method, body) => {
    if (method === 'GET') return [{ ref: 'refs/heads/forma-shares' }]
    calls.push({ path, method, body })
    if (calls.length > 1) throw Error('conflict')
    return { commit: { sha: pointer.commit } }
  }
  const result = await githubStore(packet, signal, api)
  assert.equal(result.commit, pointer.commit)
  assert.equal(calls[0].path, 'contents/objects/' + result.id + '.bin')
  assert.equal(calls[0].method, 'PUT')
  assert.equal(calls[0].body.branch, 'forma-shares')
  assert.equal(calls[0].body.content, packet.toString('base64'))
  assert.ok(!('sha' in calls[0].body))
  await assert.rejects(githubStore(packet, signal, api), /conflict/)
  assert.equal(calls.length, 2)
})
