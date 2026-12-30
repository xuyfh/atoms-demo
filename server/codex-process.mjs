import { spawn } from 'node:child_process'

// Only the explicit, loopback-only desktop launcher supplies this adapter.
const flags =
  '--ask-for-approval never exec --json --ephemeral --sandbox read-only --ignore-user-config --skip-git-repo-check --no-read-memories --web-search disabled --disable shell_tool --disable unified_exec --disable apps --disable plugins --disable browser_use --disable computer_use --effort low --color never'.split(
    ' ',
  )

export function environment() {
  const allowed = [
    'HOME',
    'PATH',
    'TMPDIR',
    'TEMP',
    'TMP',
    'LANG',
    'USERPROFILE',
    'SystemRoot',
    'APPDATA',
    'LOCALAPPDATA',
    'CODEX_HOME',
  ]
  return Object.fromEntries(allowed.filter((k) => process.env[k]).map((k) => [k, process.env[k]]))
}

export async function runCodex(cwd, prompt, signal, events, mode) {
  signal.throwIfAborted()
  const child = spawn('codex', [...flags, ...mode, '-'], {
    cwd,
    env: environment(),
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const closed = new Promise((resolve) => {
    child.on('error', () => resolve(false))
    child.once('close', (code) => resolve(code === 0))
  })
  let killTimer
  function stop() {
    if (killTimer) return
    child.kill()
    killTimer = setTimeout(() => child.kill('SIGKILL'), 2000)
  }
  signal.addEventListener('abort', stop, { once: true })
  let ok = false
  try {
    signal.throwIfAborted()
    child.stdin.on('error', () => {}).end(prompt)
    let buffer = ''
    for await (const chunk of child.stdout.setEncoding('utf8')) {
      signal.throwIfAborted()
      const lines = (buffer + chunk).split('\n')
      buffer = lines.pop()
      // Model events carry compact image handles and previews, never full panorama bytes.
      if (buffer.length > 4 * 1024 * 1024) throw Error('Codex 事件超出限制')
      for (const line of lines) if (line.trim()) events.accept(JSON.parse(line))
    }
    if (buffer.trim()) events.accept(JSON.parse(buffer))
    ok = await closed
  } finally {
    if (!ok) stop()
    await closed
    clearTimeout(killTimer)
    signal.removeEventListener('abort', stop)
    ok = events.finish(signal.aborted) && ok
  }
  signal.throwIfAborted()
  if (!ok) throw Error('Codex 未完成交付')
}
