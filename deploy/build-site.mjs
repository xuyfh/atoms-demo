import { existsSync } from 'node:fs'
import { rename, mkdir, readdir } from 'node:fs/promises'
import { build } from 'esbuild'

// GitHub Pages and the Node server use the original static Vite output.
if (existsSync('.openai/hosting.json')) {
  const files = await readdir('dist')
  await mkdir('dist/client')
  for (const file of files) await rename('dist/' + file, 'dist/client/' + file)
  await build({
    entryPoints: ['deploy/worker.mjs'],
    outfile: 'dist/server/index.js',
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    loader: { '.html': 'text' },
    bundle: true,
    minify: true,
  })
}
