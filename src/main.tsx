import { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChevronDown,
  Download,
  History,
  Settings2,
  MessageSquareText,
  AppWindow,
  HardDrive,
  Coffee,
  Share2,
} from 'lucide-react'
import { current, blank, uid, type Project, type AppFile, type Attempt, type Run, labels } from './model'
import { finish, newRun, updateStep } from './runs'
import { config, defaults, generate, offline, seed, type Service } from './engine'
import { loadProjects, saveProject, removeProject, inheritState } from './store'
import { Workspace, type View } from './Workspace'
import { Chat } from './Chat'
import { Settings, HistoryList, Projects, Dialog } from './Dialogs'
import { coffeeExample, withRecording } from './examples/coffee'
import './style.css'
import { PublishDialog } from './PublishDialog'

type Modal = 'projects' | 'settings' | 'history' | 'export' | 'publish' | null
const lastKey = 'forma:open'
const modeKey = 'forma:preferred-mode'

function restoreMode(models: string[]): Service['mode'] {
  // This is only called when the local server has explicitly enabled Codex.
  try {
    const prior = sessionStorage.getItem(modeKey)
    if (prior === 'local') return 'local'
    if (prior === 'cloud') return models.length ? 'cloud' : 'local'
  } catch {
    // Storage may be blocked. Keep the current choice in React state only.
  }
  return 'codex'
}
function errorText(err: unknown) {
  if (err instanceof TypeError) return '无法连接模型服务，请检查网络或跨域访问设置，亦可切换到本地引擎。'
  if (err instanceof DOMException && err.name === 'TimeoutError') return '请求超时，请精简需求后重试。'
  return err instanceof Error ? err.message : '生成失败，请重试。'
}
function description(files: AppFile[], prev?: AppFile) {
  const first = files[0],
    name = first.kind ? labels[first.kind] : first.title
  const action = prev && prev.kind === first.kind ? '已基于上一版修改了' : '已生成'
  return (
    action +
    '「' +
    name +
    '」。' +
    (files.length === 2
      ? '两版都可以操作，对比后选一版继续编辑。'
      : '可以在预览中试用，也可以继续描述要修改的地方。')
  )
}
function App() {
  const [projects, setProjects] = useState<Project[]>([])
  const project = projects[0]
  const file = project && current(project)
  const [modal, setModal] = useState<Modal>(null)
  const [view, setView] = useState<View>('preview')
  const [full, expand] = useState(false)
  const [pane, setPane] = useState<'chat' | 'work'>('work')
  const [{ models, codex }, setCapabilities] = useState(offline)
  const [selection, setService] = useState<Service | null>(null)
  const service = selection ?? defaults
  const [input, change] = useState('')
  const [dual, setDual] = useState(false)
  const [attempt, setAttempt] = useState<Attempt>()
  const busy = !!attempt
  const [problem, issue] = useState('')
  const [toast, notify] = useState('')
  const [saved, status] = useState<'busy' | 'yes' | 'no'>('busy')
  const controller = useRef<AbortController | null>(null)
  const timer = useRef<number | undefined>(undefined)
  function warn(msg: string) {
    notify(msg)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => notify(''), 3800)
  }
  function persist(p: Project) {
    status('busy')
    saveProject(p)
      .then(() => {
        localStorage.setItem(lastKey, p.id)
        status('yes')
      })
      .catch(() => {
        status('no')
        warn('本地保存失败，请检查浏览器存储权限或导出 HTML。')
      })
  }
  useEffect(() => {
    const useExample = new URLSearchParams(location.search).get('example') === 'codex'
    config().then((capabilities) => {
      setCapabilities(capabilities)
      if (capabilities.codex) {
        const mode = restoreMode(capabilities.models)
        setService((current) => current ?? { ...defaults, mode })
      }
    })
    loadProjects()
      .then((saved) => {
        const all = saved.map((item) => {
          const p = withRecording(item)
          if (p !== item) {
            try {
              inheritState(item.versions[1].files[0].id, p.versions[2].files[0].id)
            } catch {
              warn('旧配方仍保存在第二版。')
            }
            saveProject(p).catch(() => warn('示例更新仅在本次打开期间有效。'))
          }
          return p
        })
        all.sort((a, b) => b.updated - a.updated)
        if (useExample) {
          history.replaceState(null, '', location.pathname)
          if (!all.length) {
            const trip = seed()
            all.push(trip)
            saveProject(trip).catch(() => warn('示例仅在当前页面可用。'))
          }
          const p = coffeeExample(all)
          setPane('chat')
          setProjects([p, ...all.filter((item) => item.id !== p.id)])
          persist(p)
          return
        }
        const idx = all.findIndex((p) => p.id === localStorage.getItem(lastKey))
        if (idx > 0) all.unshift(...all.splice(idx, 1))
        if (all.length) {
          setProjects(all)
          status('yes')
        } else {
          const p = seed()
          setProjects([p])
          persist(p)
        }
      })
      .catch(() => {
        setProjects([useExample ? coffeeExample() : seed()])
        status('no')
        warn('存储不可用，项目只能在当前页面使用。')
      })
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') expand(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  if (!project)
    return (
      <div className="loading">
        <img src="./mark.svg" alt="正在加载 Forma" />
      </div>
    )
  const rev = project.versions[project.active]
  function update(p: Project) {
    const next = { ...p, updated: Date.now() }
    setProjects((all) => [next, ...all.filter((old) => old.id !== next.id)])
    persist(next)
  }
  function close() {
    setModal(null)
  }
  function reset() {
    setView('preview')
    issue('')
    change('')
    close()
    expand(false)
  }
  function open(p: Project) {
    reset()
    setPane(p.versions.length ? 'work' : 'chat')
    update(p)
  }
  function create() {
    if (!file && !project.lastAttempt) {
      close()
      setPane('chat')
      issue('')
      change('')
      requestAnimationFrame(() => document.querySelector('textarea')?.focus())
      return
    }
    open(blank())
  }
  function rename(p: Project, name: string) {
    const next = { ...p, name }
    setProjects((all) => all.map((item) => (item.id === p.id ? next : item)))
    if (project.id === p.id) persist(next)
    else saveProject(next).catch(() => warn('项目名未保存。'))
  }
  async function remove(p: Project) {
    try {
      await removeProject(p)
    } catch {
      warn('无法删除该项目，请检查浏览器存储权限。')
      return
    }
    const rest = projects.filter((item) => item.id !== p.id)
    setProjects(rest)
    if (p.id === project.id) open(rest[0] ?? blank())
  }
  function choose(i: number, compare = false) {
    reset()
    update({ ...project, active: i })
    setPane('work')
    if (compare && project.versions[i].files.length > 1) setView('compare')
    else if (i !== project.active) warn('已切换至 v' + (i + 1))
  }
  function accept(i: number) {
    update({ ...project, versions: project.versions.map((v) => (v === rev ? { ...v, chosen: i } : v)) })
    setView('preview')
    warn('正在使用方案 ' + rev.files[i].opts.variant)
  }
  async function send(text: string) {
    const prompt = text.trim()
    if (!prompt || controller.current) return
    if (file && !file.kind && service.mode === 'local') {
      issue('要修改模型生成的作品，请切换到大模型。也可以新建项目，使用五类本地模板。')
      setPane('chat')
      return
    }
    const ctrl = new AbortController()
    controller.current = ctrl
    issue('')
    const variants = dual ? (['A', 'B'] as const) : (['A'] as const)
    const id = uid()
    const runs = variants.map((v, i) =>
      newRun(
        v,
        service.mode === 'cloud'
          ? (models[i] ?? models[0])
          : service.mode === 'direct' && v === 'B' && service.b.trim()
            ? service.b.trim()
            : model,
      ),
    )
    // Each request owns its records. Only publish immutable snapshots to React.
    function publish(i: number, run: Run) {
      runs[i] = run
      setAttempt({ prompt, id, runs: runs.slice() })
    }
    setAttempt({ prompt, id, runs: runs.slice() })
    change('')
    try {
      const results = await Promise.allSettled(
        variants.map(async (variant, i) => {
          try {
            const result = await generate(prompt, file, variant, dual, service, ctrl.signal, (step) =>
              publish(i, updateStep(runs[i], step)),
            )
            ctrl.signal.throwIfAborted()
            publish(i, finish({ ...runs[i], model: result.model, variant: result.opts.variant }, 'done'))
            return result
          } catch (err) {
            publish(i, finish(runs[i], ctrl.signal.aborted ? 'cancelled' : 'failed'))
            throw err
          }
        }),
      )
      ctrl.signal.throwIfAborted()
      const files = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
      const fail = results.find((r) => r.status === 'rejected')
      if (!files.length) throw fail?.reason
      if (fail) warn('只有一版生成成功。' + errorText(fail.reason))
      if (file)
        for (const f of files)
          if (file.kind === f.kind || !f.kind) {
            try {
              inheritState(file.id, f.id)
            } catch {
              warn('应用数据复制失败，原版本仍可使用。')
            }
          }
      const next = {
        prompt,
        id,
        runs,
        files,
        chosen: files.findIndex((f) => f.issues?.length === 0) === 1 ? 1 : 0,
        parent: file?.id,
        time: Date.now(),
        summary: description(files, file),
      }
      update({
        ...project,
        lastAttempt: undefined,
        name: !file && project.name === '未命名项目' ? files[0].title : project.name,
        active: project.versions.length,
        versions: [...project.versions, next],
      })
      setView(files.length === 2 ? 'compare' : 'preview')
      setPane('work')
    } catch (err) {
      change(prompt)
      update({ ...project, lastAttempt: { id, prompt, runs } })
      if (!ctrl.signal.aborted) issue(errorText(err))
      setPane('chat')
    } finally {
      controller.current = null
      setAttempt(undefined)
    }
  }
  function rememberPublication(fragment: string) {
    const files = rev.files.map((f) => (f === file ? { ...f, published: fragment } : f))
    update({ ...project, versions: project.versions.map((v) => (v === rev ? { ...v, files } : v)) })
  }
  function download() {
    if (!file) return
    const link = document.createElement('a')
    const url = URL.createObjectURL(new Blob([file.html], { type: 'text/html;charset=utf-8' }))
    link.href = url
    link.download = project.name.replace(/[\\/:*?"<>|]/g, '-') + '-v' + (project.active + 1) + '.html'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 3000)
    close()
  }
  const model = { local: '本地引擎', codex: 'Codex CLI', cloud: models[0], direct: service.a }[service.mode]
  return (
    <main className={'app show-' + pane}>
      <header>
        <div className="brand">
          <img src="./mark.svg" alt="" />
          Forma
        </div>
        <span className="sep" />
        <button
          className="project-toggle"
          aria-label="我的项目"
          onClick={() => setModal('projects')}
          disabled={busy}
        >
          <span>{project.name}</span>
          <ChevronDown />
        </button>
        {!project.example && (
          <button
            aria-label="Codex 实例"
            className="sample"
            disabled={busy}
            title="查看 Codex 三个版本与真实执行记录"
            onClick={() => {
              open(coffeeExample(projects))
              setPane('chat')
            }}
          >
            <Coffee />
            <span>Codex 实例</span>
          </button>
        )}
        <div className={'saved ' + saved} title="保存在当前浏览器">
          <HardDrive />
          {saved === 'yes' ? '已保存至本机' : saved === 'no' ? '未能保存' : '保存中'}
        </div>
        <button
          className="icon"
          aria-label="版本历史"
          title="版本历史"
          disabled={busy || !file}
          onClick={() => setModal('history')}
        >
          <History />
        </button>
        <button
          className="icon"
          aria-label="模型设置"
          title="模型设置"
          disabled={busy}
          onClick={() => setModal('settings')}
        >
          <Settings2 />
        </button>
        <button
          className="export icon"
          title="导出 HTML"
          aria-label="导出 HTML"
          onClick={() => setModal('export')}
          disabled={!file}
        >
          <Download />
        </button>
        <button
          className="share-button"
          aria-label="分享"
          title="分享当前作品"
          disabled={busy || !file}
          onClick={() => setModal('publish')}
        >
          <Share2 />
          <span>分享</span>
        </button>
        <button
          className="publish-button"
          aria-label="发布"
          disabled={busy || !file}
          aria-haspopup="dialog"
          aria-expanded={modal === 'publish'}
          onClick={() => setModal('publish')}
        >
          {file?.published ? '已发布' : '发布'}
        </button>
      </header>
      <div className="mobile-switch">
        <button aria-pressed={pane === 'chat'} onClick={() => setPane('chat')}>
          <MessageSquareText />
          对话
        </button>
        <button aria-pressed={pane === 'work'} onClick={() => setPane('work')}>
          <AppWindow />
          {file ? '作品' : '示例'}
        </button>
      </div>
      <div className="split">
        <Chat
          {...{ project, create, input, change, model, attempt, dual, send, problem }}
          mode={service.mode}
          clear={() => issue('')}
          open={(i) => choose(i, true)}
          configure={() => setModal('settings')}
          toggle={() => setDual((v) => !v)}
          cancel={() => controller.current?.abort()}
          showHistory={() => setModal('history')}
        />
        <Workspace
          {...{ rev, view, setView, warn }}
          busy={busy}
          fullscreen={full}
          expand={() => expand(!full)}
          choose={accept}
          example={(s) => {
            change(s)
            setPane('chat')
            document.querySelector('textarea')?.focus()
          }}
        />
      </div>
      {modal === 'projects' && (
        <Projects {...{ projects, rename, remove, create, close }} selected={project.id} select={open} />
      )}
      {modal === 'settings' && (
        <Settings
          {...{ service, models, codex, close }}
          onSave={(s) => {
            setService(s)
            try {
              // A direct API key is never persisted. Refresh returns it to offline mode.
              sessionStorage.setItem(modeKey, s.mode === 'direct' ? 'local' : s.mode)
            } catch {
              // A blocked browser still retains the selection until refresh.
            }
            close()
            issue('')
            warn('模型设置已更新')
          }}
        />
      )}
      {modal === 'history' && <HistoryList project={project} choose={choose} close={close} />}
      {modal === 'publish' && file && (
        <PublishDialog
          file={file}
          version={project.active + 1}
          dual={rev.files.length > 1}
          close={close}
          remember={rememberPublication}
        />
      )}
      {modal === 'export' && file && (
        <Dialog title="导出独立网页" onClose={close}>
          <p>
            将「{project.name}」v{project.active + 1}
            {rev.files.length > 1 ? ' · 方案 ' + file.opts.variant : ''} 导出为单个 HTML 文件，可离线打开。
          </p>
          <p className="muted">
            文件包含应用源码，不含本机的对话、密钥或预览中录入的数据。导出后将脱离预览沙箱，请先检查生成的代码。
          </p>
          <button className="primary full" onClick={download}>
            <Download />
            下载 HTML
          </button>
        </Dialog>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
