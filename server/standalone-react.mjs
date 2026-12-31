import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { inlineScripts } from './html.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
async function bundle(contents, watch) {
  const { build } = await import('esbuild')
  const result = await build({
    absWorkingDir: root,
    stdin: { contents, resolveDir: root, loader: 'tsx' },
    bundle: true,
    write: false,
    target: 'es2020',
    format: 'iife',
    jsx: 'automatic',
    minify: true,
    legalComments: 'inline',
    define: { 'process.env.NODE_ENV': '"production"' },
    metafile: true,
  })
  for (const file of Object.keys(result.metafile.inputs)) {
    if (file.startsWith('src/')) watch?.(root + file)
  }
  const license = await readFile(root + 'node_modules/react/LICENSE', 'utf8')
  return '/*! React, React DOM, Scheduler\n' + license + '*/\n' + result.outputFiles[0].text
}

const imports = "import React from 'react'; import {createRoot} from 'react-dom/client';"
let runtime
export function reactScript() {
  return (runtime ??= bundle(imports + 'window.React=React;window.ReactDOM={createRoot}').then(
    (js) => '<script data-forma-react>' + js + '</script>',
  ))
}

// Revisions only send authored code to the team. Strip exactly the trusted
// bundle from a prior delivery, never a script identified by its tag alone.
export async function reactDelivery(previous = '') {
  const script = await reactScript()
  return {
    previous: previous.replace(script, ''),
    finish(html) {
      if (reactIssue(html)) throw Error('缺少 React 游戏入口。')
      return html.replace(/<script\b/i, (tag) => script + tag)
    },
  }
}

export function reactIssue(html) {
  const code = [...inlineScripts(html)].join('\n')
  if (
    html.includes('data-forma-react') ||
    !/\bReactDOM\s*\.\s*createRoot\s*\(/.test(code) ||
    !/\bReact\s*\.\s*createElement\b/.test(code)
  )
    return '请直接使用 React.createElement 和 ReactDOM.createRoot(...) 渲染游戏。交付系统会自动插入运行库，请勿自行引入。'
}

// Keep the playable export self-contained without charging the studio's first load for React twice.
export function standaloneFusion() {
  const id = 'virtual:forma-fusion'
  return {
    name: 'forma-fusion',
    resolveId(name) {
      if (name === id) return '\0' + id
    },
    async load(name) {
      if (name !== '\0' + id) return
      const js = await bundle(
        imports +
          "import Fusion from './src/recipes/fusion.tsx';" +
          "const options=JSON.parse(document.getElementById('options').textContent);" +
          "createRoot(document.getElementById('root')).render(<Fusion options={options}/>);",
        (file) => this.addWatchFile(file),
      )
      return 'export default ' + JSON.stringify(js)
    },
  }
}
