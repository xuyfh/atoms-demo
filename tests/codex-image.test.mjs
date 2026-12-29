import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile, link, symlink, truncate } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateImage, readGeneratedImage } from '../server/codex-image.mjs'
import { maxImageBytes } from '../server/image-encoder.mjs'
import sharp from 'sharp'

async function setup(t) {
  const home = await mkdtemp(join(tmpdir(), 'forma-image-test-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const thread = randomUUID()
  const dir = join(home, 'generated_images', thread)
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'exec-' + randomUUID() + '.png')
  const read = () => readGeneratedImage(home, thread)
  return { home, thread, dir, file, read }
}

test('use only the unique image under the authenticated job thread, never a sibling or relative path', async (t) => {
  const { home, thread, dir, file, read } = await setup(t)
  await writeFile(file, 'this job')
  await writeFile(join(dir, 'log.txt'), 'unrelated')
  assert.equal((await read()).toString(), 'this job')
  await assert.rejects(readGeneratedImage(home, randomUUID()))
  await assert.rejects(readGeneratedImage(home, '../generated_images/' + thread))
  await assert.rejects(readGeneratedImage(home, 'invalid'))
  await writeFile(join(dir, 'duplicate.webp'), 'ambiguous')
  await assert.rejects(read())
})
test('image file size and inode checks precede decoding', async (t) => {
  const { file, read, home } = await setup(t)
  await writeFile(file, '')
  await assert.rejects(read())
  await truncate(file, maxImageBytes + 1)
  await assert.rejects(read())
  await writeFile(file, 'external')
  await link(file, join(home, 'hard-link'))
  await assert.rejects(read())
})
test(
  'reject symlinked output and symlinked thread directory',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { home, file, dir, read } = await setup(t)
    const elsewhere = join(home, 'other.png')
    await writeFile(elsewhere, 'unrelated')
    await symlink(elsewhere, file)
    await assert.rejects(read())
    await rm(dir, { recursive: true })
    await symlink(home, dir)
    await assert.rejects(read())
  },
)
test('an already cancelled invocation cannot start a Codex image job', async () => {
  await assert.rejects(generateImage('unused', 12345, AbortSignal.abort()), { name: 'AbortError' })
})

test('stopping during outpainting cancels both edits without publishing a fallback', async () => {
  const source = await sharp({ create: { width: 160, height: 90, channels: 3, background: '#226688' } })
    .png()
    .toBuffer()
  const abort = new AbortController()
  const stages = []
  const panorama = {
    style: 'snow',
    stage: (part, fn) => {
      stages.push(part)
      return fn()
    },
  }
  const cancelled = []
  const request = async (_prompt, signal, layer, ref) => {
    if (!ref) return source
    return new Promise((_resolve, reject) => {
      signal.addEventListener(
        'abort',
        () => {
          cancelled.push(layer.side)
          reject(signal.reason)
        },
        { once: true },
      )
      if (stages.length === 2) abort.abort()
    })
  }
  await assert.rejects(
    generateImage('alpine', 12345, abort.signal, { layer: 'background' }, panorama, request),
    { name: 'AbortError' },
  )
  assert.deepEqual(stages, ['left', 'right'])
  assert.deepEqual(cancelled, stages)
})
