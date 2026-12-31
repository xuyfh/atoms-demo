import { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { MAX_HTML, PAGE_LIMIT_LABEL } from './limits.mjs'
import {
  ChevronDown,
  Download,
  History,
  Settings2,
  MessageSquareText,
  AppWindow,
  ChevronsLeft,
  Plus,
  ListChecks,
  Coffee,
  Share2,
  Sparkles,
  UsersRound,
} from 'lucide-react'
import {
  current,
  blank,
  uid,
  type Project,
  type AppFile,
  type Attempt,
  type Variant,
  type Run,
  labels,
} from './model'
import { finish, newRun, updateStep } from './runs'
import { cloneLayers } from './layers'
import { deskRequest, deskTeamModel } from './desk-client'
import { hostedStudio } from './public-entry.mjs'
import { config, defaults, generate, offline, seed, type Service, type Capabilities } from './engine'
import { loadProjects, saveProject, removeProject, inheritState } from './store'
import { BuildWorkspace } from './BuildWorkspace'
import type { Playback } from './Timeline'
import { Workspace, type View } from './Workspace'
import { Chat } from './Chat'
import { notifyTeamCompletion } from './CompletionNotice'
import { Settings, HistoryList, Projects, Dialog } from './Dialogs'
import { teamExample } from './examples/team'
import { gameExample, reviewExample } from './examples/game'
import type { Actor } from './team'
import { coffeeExample, withRecording } from './examples/coffee'
import './style.css'
import { PublishDialog, ShareReceiver } from './PublishDialog'
import type { DesignTarget, DesignMode } from './design'
import './studio.css'
import { sceneFor, type Progress } from './scenes'

const CloudStudio = lazy(() => import('./CloudStudio'))
const pages = location.hostname === 'xuyfh.github.io'
const onlineCodex = pages ? hostedStudio + '?home' : undefined
const studioPath = location.pathname + (pages ? '?local=1' : '')
const games = {
  async christmas(projects: Project[], recorded = false) {
    const { winterExample } = await import('./examples/winter')
    return winterExample(projects, recorded)
  },
  'christmas-ai': (projects: Project[]) => gameExample(projects, 'christmas-ai'),
  layers: reviewExample,
  unbox: (projects: Project[]) => gameExample(projects, 'unbox'),
  panorama: (projects: Project[]) => gameExample(projects, 'panorama'),
  'winter-fast': (projects: Project[], progress?: Progress) => gameExample(projects, 'winter-fast', progress),
  'panorama-hd': (projects: Project[], progress?: Progress) => gameExample(projects, 'panorama-hd', progress),
}

function findExample(key: string | null, version: string | null) {
  switch (key) {
    case 'christmas':
      return (projects: Project[]) => games.christmas(projects, version === '1')
    case 'unbox':
    case 'panorama':
    case 'winter-fast':
    case 'panorama-hd':
    case 'christmas-ai':
      return games[key]
    case 'layers':
      return version === '2' ? games.layers : (projects: Project[]) => gameExample(projects, 'layers')
    case 'team':
      return teamExample
    case 'codex':
      return coffeeExample
  }
}

type SceneKey = 'winter-fast' | 'panorama-hd'
function isSceneKey(key: string | null): key is SceneKey {
  return key === 'winter-fast' || key === 'panorama-hd'
}

type Modal = 'projects' | 'settings' | 'history' | 'export' | 'publish' | 'share' | null
const lastKey = 'forma:open'
const modeKey = 'forma:preferred-mode'
function draftProject(projects: Project[]) {
  return projects.find((p) => !p.versions.length && !p.lastAttempt && p.name === '未命名项目') ?? blank()
}

function restoreMode({ models, guest }: Capabilities): Service['mode'] {
  try {
    if (guest?.invited) sessionStorage.removeItem(modeKey)
    const prior = sessionStorage.getItem(modeKey)
    if (prior === 'local') return 'local'
    if (prior === 'cloud') return models.length ? 'cloud' : 'local'
  } catch {
    // Storage may be blocked. Keep the current choice in React state only.
  }
  return guest ? 'cloud' : 'codex'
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
  const [inCloud, setCloud] = useState(new URLSearchParams(location.search).has('team'))
  function startCloud() {
    if (pages) {
      window.open(hostedStudio + '?team=1', '_blank', 'noopener,noreferrer')
      return
    }
    history.replaceState(null, '', '?team=1')
    setModal(null)
    setCloud(true)
  }

  const [openingScene, setOpeningScene] = useState<{ key: SceneKey; percent: number; error?: boolean }>()
  async function loadSceneProject(key: SceneKey, items: Project[]) {
    setOpeningScene({ key, percent: 0 })
    try {
      const p = await games[key](items, (fraction) => {
        const percent = Math.min(100, Math.floor(fraction * 100))
        setOpeningScene((s) => (s && s.percent !== percent ? { key, percent } : s))
      })
      setOpeningScene(undefined)
      return p
    } catch {
      setOpeningScene({ key, percent: 0, error: true })
      return null
    }
  }
  const [projects, setProjects] = useState<Project[]>([])
  const project = projects[0]
  const file = project && current(project)
  const [modal, setModal] = useState<Modal>(null)
  const [view, setView] = useState<View>('preview')
  const [design, setDesign] = useState<DesignMode>(null)
  const [temp, preview] = useState<string | null>(null)
  const [target, setTarget] = useState<DesignTarget>()
  const [tasks, setTasks] = useState<'closed' | 'pill' | 'open'>('pill')
  const [collapsed, collapse] = useState(false)
  const [full, expand] = useState(false)
  const [pane, setPane] = useState<'chat' | 'work'>('work')
  const [{ models, codex, team: available, guest, guestUnavailable }, setCapabilities] = useState(offline)
  const [reconnecting, setReconnecting] = useState(false)
  const [teamMode, setTeamMode] = useState(false)
  const [recipient, setRecipient] = useState<Actor>()
  function setTeam(on: boolean) {
    if (!on) setRecipient(undefined)
    if (on && guest) setDual(false)
    setTeamMode(on)
  }
  const [selection, setService] = useState<Service | null>(null)
  const service = selection ?? defaults
  const [input, change] = useState('')
  const [brief, setBrief] = useState('')
  const [dualMode, setDual] = useState(false)
  const remoteGuest = service.mode === 'cloud' ? guest : undefined
  const team = remoteGuest
    ? remoteGuest.team && (remoteGuest.trial || (file?.desk ? !!file.deskTeam : teamMode))
    : service.mode === 'codex' && available && teamMode
  const dual = dualMode && !(remoteGuest && team)
  const [attempt, setAttempt] = useState<Attempt>()
  const busy = !!attempt
  const [follow, setFollow] = useState(true)
  const [planRequest, requestPlan] = useState<{ variant: Variant }>()
  const [plannerRun, setPlannerRun] = useState<Run>()
  const [session, setPlayback] = useState<Playback>()
  const playback = session?.run
  const onPlayback = useCallback((next?: Playback) => {
    setPlayback(next)
    if (!next) {
      requestPlan(undefined)
      setFollow(true)
    }
  }, [])
  const [drafts, setDrafts] = useState<Partial<Record<Variant, AppFile>>>({})
  const [queue, setQueue] = useState<string[]>([])
  const [paused, setPaused] = useState<string[]>([])
  // The next request must use the latest queued text even if the active fetch
  // finishes in the same browser task as enqueue or removal.
  const waiting = useRef<string[]>([])
  function replaceQueue(next: string[]) {
    waiting.current = next
    setQueue(next)
  }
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
  const lastSave = useRef(0)
  function persist(p: Project) {
    const sequence = ++lastSave.current
    status('busy')
    saveProject(p)
      .then(() => {
        if (sequence !== lastSave.current) return
        localStorage.setItem(lastKey, p.id)
        status('yes')
      })
      .catch(() => {
        if (sequence !== lastSave.current) return
        status('no')
        warn('本地保存失败，请检查浏览器存储权限或导出 HTML。')
      })
  }
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const example = params.get('example')
    const useExample = findExample(example, params.get('version'))
    let startHome = params.has('home')
    const connected = config().then((capabilities) => {
      setCapabilities(capabilities)
      if (capabilities.codex || capabilities.guest) {
        const mode = restoreMode(capabilities)
        if (mode === 'cloud' && capabilities.guest?.team) setTeam(true)
        setService((current) => current ?? { ...defaults, mode })
      }
      return capabilities
    })
    // Resolve the model before presenting the first send button. A slow config
    // response must not send the visitor's first prompt to a different engine.
    Promise.all([connected, loadProjects().catch(() => undefined)])
      .then(async ([capabilities, saved]) => {
        if ((capabilities.guest || capabilities.guestUnavailable) && !saved?.length && !params.has('team'))
          startHome = true
        if (!saved) throw Error('项目存储不可用。')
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
        if (useExample || startHome) {
          if (!all.length) {
            const trip = seed()
            all.push(trip)
            saveProject(trip).catch(() => warn('示例仅在当前页面可用。'))
          }
          const p = isSceneKey(example)
            ? await loadSceneProject(example, all)
            : useExample
              ? await useExample(all)
              : draftProject(all)
          if (!p) return
          history.replaceState(null, '', studioPath)
          setPane(example === 'christmas' && p.active === 1 ? 'work' : 'chat')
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
      .catch(async () => {
        const fallback = useExample
          ? await Promise.resolve(useExample([])).catch(() => blank())
          : startHome
            ? blank()
            : seed()
        setProjects([fallback])
        status('no')
        warn('存储不可用，项目只能在当前页面使用。')
      })
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        setDesign(null)
        preview(null)
        expand(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  if (inCloud && project)
    return (
      <Suspense fallback={<div className="loading">正在连接协作服务…</div>}>
        <CloudStudio
          source={file ? { html: file.html, name: project.name } : undefined}
          exit={() => {
            history.replaceState(null, '', studioPath)
            setCloud(false)
          }}
          importFile={(name, html) => {
            const draft = blank()
            const id = uid()
            open({
              ...draft,
              name,
              active: 0,
              versions: [
                {
                  id: uid(),
                  time: Date.now(),
                  prompt: '从协作项目导入',
                  summary: '已保存独立副本，后续本机编辑不会改变团队文稿。',
                  chosen: 0,
                  files: [{ id, model: '协作副本', title: name, html, opts: { variant: 'A' } }],
                },
              ],
            })
            history.replaceState(null, '', studioPath)
            setCloud(false)
          }}
        />
      </Suspense>
    )
  if (openingScene) {
    const { key, percent, error } = openingScene
    const scene = sceneFor(key + '-1')!
    return (
      <div className="loading opening-scene">
        <img src="./mark.svg" alt="Forma" />
        <strong role={error ? 'alert' : 'status'}>
          {error
            ? '高清原图未能载入'
            : percent === 100
              ? '正在核对原图并恢复项目…'
              : '正在载入高清原图 · ' + percent + '%'}
        </strong>
        {!error && <progress aria-label="高清原图下载" value={percent} max={100} />}
        <span>
          {scene.width} × {scene.height} · {(scene.bytes / 1048576).toFixed(2)} MiB PNG
        </span>
        <a href={'./view.html#sample=1.' + scene.key} target="_blank" rel="noopener noreferrer">
          在新标签页先试玩 ↗
        </a>
        {error && (
          <div>
            <button
              onClick={() => {
                if (project) setOpeningScene(undefined)
                else location.replace('./?home')
              }}
            >
              返回首页
            </button>
            <button
              className="primary"
              onClick={() => {
                if (!project) location.reload()
                else
                  void loadSceneProject(key, projects).then((p) => {
                    if (p) open(p)
                  })
              }}
            >
              重新加载
            </button>
          </div>
        )}
      </div>
    )
  }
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
  function applyService(next: Service) {
    if (next.mode === 'cloud' && guest?.team) {
      if (service.mode !== 'cloud') setTeam(true)
    } else if (next.mode !== 'codex') setTeam(false)
    setService(next)
    try {
      // A direct API key is never persisted. Refresh returns it to offline mode.
      sessionStorage.setItem(modeKey, next.mode === 'direct' ? 'local' : next.mode)
    } catch {
      // A blocked browser still retains the selection until refresh.
    }
    close()
    issue('')
    warn('模型设置已更新')
  }
  async function reconnect() {
    if (reconnecting || controller.current) return
    setReconnecting(true)
    try {
      const next = await config()
      if (controller.current) return
      if (next.guest) {
        setCapabilities(next)
        applyService({ ...defaults, mode: 'cloud' })
        setTeam(next.guest.team)
        setDual(false)
      } else {
        warn(next.guestUnavailable ?? '暂时无法连接远程演示，请稍后重试。')
        if (next.guestUnavailable) setCapabilities(next)
      }
    } finally {
      setReconnecting(false)
    }
  }
  function switchDesign(next: DesignMode) {
    preview(null)
    setDesign(next)
    if (next === 'theme') {
      collapse(false)
      expand(false)
      setPane('chat')
    } else if (next || design === 'theme') setPane('work')
  }
  function select(t: DesignTarget) {
    setTarget(t)
    switchDesign(null)
    collapse(false)
    expand(false)
    setPane('chat')
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus())
  }
  function reset() {
    replaceQueue([])
    setPaused([])
    onPlayback(undefined)
    setPlannerRun(undefined)
    requestPlan(undefined)
    setFollow(true)
    setRecipient(undefined)
    setBrief('')
    setTasks('pill')
    switchDesign(null)
    setTarget(undefined)
    collapse(false)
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
      setRecipient(undefined)
      setBrief('')
      close()
      setPane('chat')
      issue('')
      change('')
      requestAnimationFrame(() => document.querySelector('textarea')?.focus())
      return
    }
    open(draftProject(projects))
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
  function clone(index: number) {
    const src = project.versions[index]
    const base = src.files[src.chosen]
    const copy = { ...base, id: uid(), published: undefined, clonedLayers: cloneLayers(project, base) }
    try {
      inheritState(base.id, copy.id)
    } catch {
      warn('未能复制应用数据，原项目仍可用。')
    }
    open({
      ...blank(),
      name: project.name + ' 副本',
      description: project.description,
      active: 0,
      versions: [
        {
          id: uid(),
          time: Date.now(),
          files: [copy],
          chosen: 0,
          prompt: '克隆「' + project.name + '」版本 ' + (index + 1),
          summary: base.backend
            ? '已复制所选版本，副本与原版共用云端记录。'
            : '已复制所选版本，可以独立编辑和发布。',
        },
      ],
    })
  }
  function edit(html: string, summary: string) {
    if (!file || controller.current || html === file.html) return
    if (file.backend) return warn('云应用需要同时校验前端和后端规则，请用远程团队对话修改。')
    if (new Blob([html]).size > MAX_HTML) {
      warn('未保存修改，单文件网页不能超过 ' + PAGE_LIMIT_LABEL + '。')
      return
    }
    setBrief('')
    const documentCopy = document.createElement('template')
    documentCopy.innerHTML = html
    const title = documentCopy.content.querySelector('title')?.textContent?.trim().slice(0, 60) || file.title
    // A template regeneration would overwrite manual changes. Preserve the edited document as the next model input.
    const next: AppFile = {
      id: uid(),
      html,
      title,
      opts: { variant: file.opts.variant, title },
      model: view === 'code' ? '代码编辑' : '可视化编辑',
    }
    try {
      inheritState(file.id, next.id)
    } catch {
      warn('已有数据保留在原版本，未能复制到新版本。')
    }
    update({
      ...project,
      lastAttempt: undefined,
      active: project.versions.length,
      versions: [
        ...project.versions,
        {
          prompt: summary,
          summary: '已保存为版本 ' + (project.versions.length + 1) + '，可以在版本历史中切回原版。',
          time: Date.now(),
          id: uid(),
          parent: file.id,
          files: [next],
          chosen: 0,
        },
      ],
    })
    switchDesign(null)
    setTarget(undefined)
    setView('preview')
    setPane('work')
  }
  function accept(i: number) {
    setTarget(undefined)
    update({ ...project, versions: project.versions.map((v) => (v === rev ? { ...v, chosen: i } : v)) })
    setView('preview')
    warn('正在使用方案 ' + rev.files[i].opts.variant)
  }
  async function send(text: string, originalRequest?: string, base: Project = project, queued = false) {
    const file = current(base)
    const prompt = text.trim()
    if (!prompt || controller.current) return
    const coordinated = team
    const agent = coordinated && !queued ? recipient : undefined
    const request = remoteGuest ? deskRequest(prompt, file, remoteGuest, coordinated, agent) : undefined
    if (request && 'error' in request) {
      issue(request.error)
      setPane('chat')
      return
    }
    if (file && (!file.kind || target) && service.mode === 'local') {
      issue('按元素或源码继续修改需要连接模型。也可以直接使用预览中的「修改文本」和「主题」。')
      setPane('chat')
      return
    }
    switchDesign(null)
    setTarget(undefined)
    setPlannerRun(undefined)
    setFollow(true)
    requestPlan(undefined)
    setDrafts({})
    onPlayback(undefined)
    collapse(false)
    expand(false)
    const ctrl = new AbortController()
    controller.current = ctrl
    issue('')
    if (request && coordinated) setPane('chat')
    // Parallel A/B responses can arrive out of order. Use the lower balance
    // returned by the server for this submission, including failed attempts.
    let balance: number | undefined
    function onRemaining(value: number) {
      balance = Math.min(balance ?? value, value)
      const remaining = balance
      setCapabilities((prior) => (prior.guest ? { ...prior, guest: { ...prior.guest, remaining } } : prior))
    }
    const provider = request
      ? { ...service, guest: { request, onRemaining } }
      : coordinated
        ? { ...service, team: true, recipient: agent }
        : service
    const variants = dual ? (['A', 'B'] as const) : (['A'] as const)
    const id = uid()
    const runs = variants.map((v, i) =>
      newRun(
        v,
        service.mode === 'cloud'
          ? request?.team
            ? deskTeamModel
            : (models[i] ?? models[0])
          : service.mode === 'direct' && v === 'B' && service.b.trim()
            ? service.b.trim()
            : coordinated
              ? 'Codex CLI · 团队'
              : model,
        !!request,
      ),
    )
    // Each request owns its records. Only publish immutable snapshots to React.
    function publish(i: number, run: Run) {
      runs[i] = run
      setAttempt({ prompt, originalRequest, recipient: agent, id, runs: runs.slice() })
    }
    setAttempt({ prompt, originalRequest, recipient: agent, id, runs: runs.slice() })
    if (!queued) change('')
    let continuation: Project | undefined
    try {
      const results = await Promise.allSettled(
        variants.map(async (variant, i) => {
          try {
            const result = await generate(
              prompt,
              file,
              variant,
              dual,
              provider,
              ctrl.signal,
              (step) => publish(i, updateStep(runs[i], step)),
              (html) => {
                if (ctrl.signal.aborted) return
                const preview: AppFile = {
                  id: uid(),
                  title: '临时预览',
                  model: 'Codex CLI · 团队',
                  html,
                  opts: { variant },
                }
                setDrafts((current) => ({ ...current, [variant]: preview }))
              },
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
        originalRequest,
        recipient: agent,
        ...(request?.team ? { recorded: true } : {}),
        id,
        runs,
        files,
        chosen: files.findIndex((f) => f.issues?.length === 0) === 1 ? 1 : 0,
        parent: file?.id,
        time: Date.now(),
        summary: description(files, file),
      }
      const completed = {
        ...base,
        lastAttempt: undefined,
        name: !file && base.name === '未命名项目' ? files[0].title : base.name,
        active: base.versions.length,
        versions: [...base.versions, next],
      }
      update(completed)
      setRecipient(undefined)
      setView(files.length === 2 ? 'compare' : 'preview')
      if (coordinated && !fail && balance !== 0 && waiting.current.length) continuation = completed
      else {
        if (coordinated && !fail && !files.some((f) => f.issues?.length)) notifyTeamCompletion()
        setPane('work')
        if (
          coordinated &&
          !file &&
          !fail &&
          !files[next.chosen].issues?.length &&
          runs.some((r) => r.steps.some((step) => step.kind === 'plan'))
        )
          setModal('publish')
      }
    } catch (err) {
      change((typed) => typed || prompt)
      update({ ...base, lastAttempt: { id, prompt, originalRequest, recipient: agent, runs } })
      if (!ctrl.signal.aborted) issue(errorText(err))
      setPane('chat')
    } finally {
      controller.current = null
      setAttempt(undefined)
      setDrafts({})
      requestPlan(undefined)
      setFollow(true)
    }
    if (continuation) {
      const [head, ...rest] = waiting.current
      replaceQueue(rest)
      void send(head, undefined, continuation, true)
    } else if (waiting.current.length) {
      // Pause remaining drafts after failure/stop. Nothing is automatically retried.
      const unsent = waiting.current
      replaceQueue([])
      setPaused((old) => [...old, ...unsent])
      warn('队列已暂停，点击消息可取回草稿。')
    }
  }
  function showPlan(run: Run) {
    setPane('work')
    if (attempt || playback) {
      setFollow(false)
      requestPlan({ variant: run.variant })
    } else if (file) {
      setPlannerRun(run)
      switchDesign(null)
      setView('planner')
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
  const model = {
    local: '本地引擎',
    codex: 'Codex CLI',
    cloud: remoteGuest && team ? deskTeamModel : models[0],
    direct: service.a,
  }[service.mode]
  const home = !file && !attempt && !project.lastAttempt
  const saves = { yes: '已保存至本机', no: '未能保存', busy: '保存中' }
  const historyList = () => setModal('history')
  const publish = () => setModal('publish')
  const replay = playback && rev && file ? { id: rev.id, prompt: rev.prompt, runs: [playback] } : undefined
  const building = (team && attempt) || replay
  const showWorkspace = !!(file || building)
  const leftHidden = collapsed && !!file && !building
  const replayReady = playback?.steps.some(
    (s) => s.actor === 'alex' && (s.handoff || (s.kind === 'delegate' && s.status === 'done')),
  )
  const projectLabel =
    building && !file && project.name === '未命名项目' ? building.prompt.slice(0, 28) : project.name
  return (
    <main className={'app show-' + pane + (leftHidden ? ' collapsed' : '') + (home ? ' home' : '')}>
      <header>
        <div className="project-tools">
          <button className="brand" aria-label="返回首页" title="返回首页" onClick={create} disabled={busy}>
            <img src="./mark.svg" alt="" />
            {home && 'Forma'}
          </button>
          <button
            className="project-toggle"
            aria-label="我的项目"
            title="我的项目"
            onClick={() => setModal('projects')}
            disabled={busy}
          >
            <span>{home ? '我的项目' : projectLabel}</span>
            <ChevronDown />
          </button>
          {file && !building && (
            <button
              className="icon tasks-toggle"
              title="构建任务"
              aria-label="构建任务"
              aria-expanded={tasks === 'open'}
              onClick={() => setTasks(tasks === 'open' ? 'pill' : 'open')}
            >
              <ListChecks />
            </button>
          )}
          <button
            className="icon create-project"
            aria-label="新建项目"
            title="新建项目"
            onClick={create}
            disabled={busy}
          >
            <Plus />
          </button>
          {!project.example && !building && (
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
          {file && (
            <button
              className="icon history"
              aria-label="版本历史"
              title="版本历史"
              disabled={busy}
              onClick={historyList}
            >
              <History />
            </button>
          )}
          {file && !building && (
            <button
              className="icon collapse-chat"
              aria-label="收起对话"
              title="收起对话"
              onClick={() => collapse(true)}
            >
              <ChevronsLeft />
            </button>
          )}
        </div>
        <div className="top-actions">
          {onlineCodex && (
            <a
              className="codex-link"
              href={onlineCodex}
              rel="noopener noreferrer"
              target="_blank"
              title="前往 Codex 公开演示和协作空间，当前项目留在此处"
            >
              <Sparkles />
              云端工作台
            </a>
          )}
          <button
            className="icon team-space-entry"
            aria-label="协作空间"
            title="协作空间 · 成员、数据库与域名"
            onClick={startCloud}
            disabled={busy || !!building}
          >
            <UsersRound />
            {home && <span>协作空间</span>}
          </button>
          {building && !file && (
            <>
              <button className="share-button" disabled aria-label="分享">
                <Share2 />
                <span>分享</span>
              </button>
              <button disabled className="publish-button">
                发布
              </button>
            </>
          )}
          <button
            className="icon settings"
            aria-label="模型设置"
            title="模型设置"
            disabled={busy}
            onClick={() => setModal('settings')}
          >
            <Settings2 />
          </button>
          {file && (
            <>
              <button
                className="export icon"
                title="导出 HTML"
                aria-label="导出 HTML"
                onClick={() => setModal('export')}
              >
                <Download />
              </button>
              <button
                className="share-button"
                aria-label="分享"
                title="分享当前作品"
                disabled={busy}
                onClick={() => setModal(file.published ? 'publish' : 'share')}
              >
                <Share2 />
                <span>分享</span>
              </button>
              <button
                className="publish-button"
                aria-label="发布"
                disabled={busy}
                aria-haspopup="dialog"
                aria-expanded={modal === 'publish'}
                onClick={publish}
              >
                {file.published ? '已发布' : '发布'}
              </button>
            </>
          )}
        </div>
      </header>
      {showWorkspace && (
        <div className="mobile-switch">
          <button aria-pressed={pane === 'chat'} onClick={() => setPane('chat')}>
            <MessageSquareText />
            对话
          </button>
          <button aria-pressed={pane === 'work'} onClick={() => setPane('work')}>
            <AppWindow />
            作品
          </button>
        </div>
      )}
      <div className="split">
        <Chat
          key={'chat-' + project.id}
          replaying={!!replay}
          projects={() => setModal('projects')}
          {...{ available, team, setTeam, recipient, setRecipient, onPlayback, showPlan, queue, paused }}
          enqueue={(text) => {
            if (!controller.current || !team) return
            replaceQueue([...waiting.current, text])
            change('')
          }}
          dequeue={(index, isPaused) => {
            if (isPaused) setPaused((old) => old.filter((_, i) => index !== i))
            else replaceQueue(waiting.current.filter((_, i) => index !== i))
          }}
          gameExample={(key) => {
            const loading = isSceneKey(key) ? loadSceneProject(key, projects) : games[key](projects)
            void loading
              .then((p) => {
                if (!p || controller.current) return
                open(p)
                if (key !== 'christmas') setPane('chat')
              })
              .catch(() => warn('示例载入失败，请刷新后再试。'))
          }}
          teamExample={() => {
            open(teamExample(projects))
            setPane('chat')
          }}
          sample={() => {
            open(coffeeExample(projects))
            setPane('chat')
          }}
          brief={brief}
          setBrief={setBrief}
          {...{
            project,
            input,
            change,
            model,
            attempt,
            dual,
            send,
            problem,
            clone,
            tasks,
            setTasks,
            design,
            preview,
            edit,
            target,
            warn,
            home,
          }}
          saved={saves[saved]}
          dismissTarget={() => setTarget(undefined)}
          closeThemes={() => switchDesign(null)}
          recent={projects.filter((p) => p.id !== project.id && p.versions.length > 0).slice(0, 6)}
          selectProject={open}
          mode={service.mode}
          guest={remoteGuest}
          {...{ reconnect, reconnecting }}
          guestUnavailable={service.mode === 'local' ? guestUnavailable : undefined}
          onlineCodex={onlineCodex}
          useLocal={() => applyService(defaults)}
          clear={() => issue('')}
          open={(i) => {
            choose(i, true)
            if ((project.example === 'christmas' || project.example === 'layers') && i === 0) setPane('chat')
          }}
          configure={() => setModal('settings')}
          toggle={() => setDual((v) => !v)}
          cancel={() => controller.current?.abort()}
          showHistory={historyList}
          publish={publish}
        />
        {building ? (
          <BuildWorkspace
            key={building.id}
            attempt={building}
            {...{ follow, setFollow, planRequest, warn }}
            previous={replay ? undefined : file}
            pauseReplay={replay ? session?.pause : undefined}
            project={project}
            drafts={replay ? (file && replayReady ? { [file.opts.variant]: file } : {}) : drafts}
          />
        ) : (
          file && (
            <Workspace
              plannerRun={plannerRun}
              key={'workspace-' + project.id}
              {...{ project, view, warn, busy, design, switchDesign, select, edit, temp, collapsed }}
              setView={(next) => {
                setPlannerRun(undefined)
                switchDesign(null)
                setView(next)
              }}
              restore={() => collapse(false)}
              fullscreen={full}
              expand={() => {
                if (design === 'theme') switchDesign(null)
                expand(!full)
              }}
              updateInfo={(name, description) =>
                update({ ...project, name, description: description || undefined })
              }
              choose={accept}
              showHistory={historyList}
              share={publish}
            />
          )
        )}
      </div>
      {modal === 'share' && file && (
        <Dialog className="publication sharing" title="分享作品" onClose={close}>
          <p>将「{file.title}」的当前版本发给其他人。</p>
          <button onClick={startCloud}>
            <UsersRound />
            <span>
              邀请协作者<small>共同编辑、设置权限，管理项目数据库和域名。</small>
            </span>
          </button>
          <button onClick={publish}>
            <Share2 />
            <span>
              通过链接分享
              <small>
                {file.backend
                  ? '持链接者可读取共享记录，并按应用规则写入。'
                  : '发布后，持链接的人可以打开和使用作品。'}
              </small>
            </span>
          </button>
          <button onClick={() => setModal('export')}>
            <Download />
            <span>
              导出 HTML 文件
              <small>
                {file.backend
                  ? '仅导出源码和后端声明。在线使用请分享链接。'
                  : '保存为独立网页，可离线打开或自行发送。'}
              </small>
            </span>
          </button>
          <small>
            {file.backend
              ? '云端记录会在各版本间共享。请勿录入隐私信息。'
              : '分享与导出不包含项目对话和预览中填写的数据。'}
          </small>
        </Dialog>
      )}
      {modal === 'projects' && (
        <Projects {...{ projects, rename, remove, create, close }} selected={project.id} select={open} />
      )}
      {modal === 'settings' && (
        <Settings {...{ service, models, codex, guest, close }} onSave={applyService} />
      )}
      {modal === 'history' && <HistoryList project={project} choose={choose} close={close} />}
      {modal === 'publish' && file && (
        <PublishDialog
          file={file}
          version={project.active + 1}
          dual={rev.files.length > 1}
          close={close}
          exportPage={() => setModal('export')}
          remember={rememberPublication}
        />
      )}
      {modal === 'export' && file && (
        <Dialog title="导出独立网页" onClose={close}>
          <p>
            将「{project.name}」v{project.active + 1}
            {rev.files.length > 1 ? ' · 方案 ' + file.opts.variant : ''}{' '}
            {file.backend
              ? '导出前端源码和后端规则。云端数据不随文件导出，运行时请用在线链接。'
              : '导出为单个 HTML 文件，可离线打开。'}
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
createRoot(document.getElementById('root')!).render(
  new URLSearchParams(location.search).get('share-receiver') === '1' ? <ShareReceiver /> : <App />,
)
