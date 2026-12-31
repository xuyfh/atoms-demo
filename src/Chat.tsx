import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Copy,
  House,
  Coffee,
  Gift,
  Images,
  Zap,
  ImageUpscale,
  GalleryHorizontal,
  PackageOpen,
  Layers,
  Folders,
  UsersRound,
  Check,
  ChevronDown,
  CircleAlert,
  Columns2,
  FileCode2,
  CopyPlus,
  Paperclip,
  Hammer,
  ClipboardList,
  SlidersHorizontal,
  MousePointerSquareDashed,
  Folder,
  CheckCircle2,
  Circle,
  Plus,
  Square,
  Laptop,
  Bot,
  X,
} from 'lucide-react'
import { Timeline, type Playback } from './Timeline'
import { Menu } from './Menu'
import { useCompletionNotice } from './CompletionNotice'
import { TeamFaces } from './TeamFaces'
import { TeamMenu, TeamPicker, TeamStrip, type TeamControls } from './TeamPicker'
import { isActor, members, type Actor } from './team'
import { Plan, shouldClarify } from './Plan'
import { deskRequest, deskTeamUsage, type GuestAccess } from './desk-client'
import { MAX_DESK_PROMPT } from './desk-protocol.mjs'
import type { DesignMode, DesignTarget } from './design'
import {
  current,
  kinds,
  ideas,
  labels,
  type Attempt,
  type Project,
  type GameExample,
  type Revision,
  type Run,
  type Mode,
} from './model'
const Themes = lazy(() => import('./Themes').then((m) => ({ default: m.Themes })))
interface Props extends TeamControls {
  replaying: boolean
  onPlayback: (playback?: Playback) => void
  showPlan: (run: Run) => void
  queue: string[]
  paused: string[]
  gameExample: (key: GameExample) => void
  enqueue: (text: string) => void
  dequeue: (index: number, isPaused: boolean) => void
  project: Project
  open: (i: number) => void
  clone: (i: number) => void
  tasks: 'closed' | 'pill' | 'open'
  setTasks: (v: Props['tasks']) => void
  saved: string
  brief: string
  setBrief: (s: string) => void
  projects: () => void
  sample: () => void
  target?: DesignTarget
  dismissTarget: () => void
  design: DesignMode
  closeThemes: () => void
  preview: (html: string | null) => void
  edit: (html: string, summary: string) => void
  warn: (s: string) => void
  home: boolean
  recent: Project[]
  selectProject: (p: Project) => void
  publish: () => void
  configure: () => void
  mode: Mode
  guest?: GuestAccess
  guestUnavailable?: string
  reconnect: () => void
  reconnecting: boolean
  onlineCodex?: string
  useLocal: () => void
  model: string
  input: string
  change: (s: string) => void
  send: (s: string, request?: string) => void
  cancel: () => void
  attempt?: Attempt
  problem: string
  clear: () => void
  dual: boolean
  toggle: () => void
  showHistory: () => void
}
function Prompt({
  text,
  originalRequest,
  recipient,
}: {
  text: string
  originalRequest?: string
  recipient?: Actor
}) {
  const [copied, copy] = useState(false)
  const label = originalRequest || text
  async function copyText() {
    try {
      await navigator.clipboard.writeText(text)
      copy(true)
      window.setTimeout(() => copy(false), 1600)
    } catch {
      const range = document.createRange()
      const selection = window.getSelection()
      const prompt = ref.current
      if (selection && prompt) {
        range.selectNodeContents(prompt)
        selection.removeAllRanges()
        selection.addRange(range)
      }
    }
  }
  const ref = useRef<HTMLDivElement>(null)
  return (
    <>
      <div className="prompt">
        <button onClick={copyText} aria-label="复制需求" title={copied ? '已复制' : '复制需求'}>
          {copied ? <Check /> : <Copy />}
        </button>
        <div className="bubble" ref={ref}>
          {isActor(recipient) && <span className="prompt-recipient">@{members[recipient].name} </span>}
          {label.length > 100 ? (
            <details>
              <summary>{label.slice(0, 34)}…</summary>
              {label}
            </details>
          ) : (
            label
          )}
        </div>
      </div>
      {originalRequest && (
        <details className="confirmed-plan">
          <summary>
            <ClipboardList />
            已确认的构建计划 <small>只读</small>
            <ChevronDown />
          </summary>
          <p>{text}</p>
        </details>
      )}
    </>
  )
}
function Message({
  rev,
  onPlayback,
  showPlan,
  trackScroll,
  index,
  onOpen,
  onClone,
  active,
  busy,
}: {
  rev: Revision
  onPlayback?: Props['onPlayback']
  showPlan?: Props['showPlan']
  trackScroll: () => void
  index: number
  onOpen: () => void
  onClone: () => void
  active: boolean
  busy: boolean
}) {
  const file = rev.files[rev.chosen]
  const run = rev.runs?.find((r) => r.variant === file.opts.variant)
  const hasTeam = run?.steps.some((s) => s.actor)
  const delivered = run?.steps.some((s) => s.handoff && s.actor === 'mike')

  return (
    <article data-current={active}>
      <Prompt text={rev.prompt} originalRequest={rev.originalRequest} recipient={rev.recipient} />
      {rev.runs?.length ? (
        <Timeline
          runs={rev.runs}
          model={file.model}
          selected={file.opts.variant}
          live={false}
          onResize={trackScroll}
          recorded={rev.recorded && !busy}
          initiallyOpen={active && (rev.recorded || hasTeam)}
          onPlan={showPlan}
          onSelectRecording={active ? undefined : onOpen}
          onPlayback={onPlayback}
        />
      ) : (
        <div className="byline">
          <img src="./mark.svg" alt="" />
          Forma <small>{file.model}</small>
        </div>
      )}
      {!delivered && <p>{rev.summary}</p>}
      <div className="revision" data-team={hasTeam}>
        <button className="artifact" onClick={onOpen} disabled={busy}>
          <span className="file-icon">
            <FileCode2 />
          </span>
          <span>
            <b>
              版本 {index + 1}
              {!hasTeam && ' · ' + file.title}
            </b>
            <small>
              {hasTeam ? (
                rev.originalRequest || rev.prompt
              ) : (
                <>
                  v{index + 1} {rev.files.length > 1 ? ' · 2 个方案' : ' · index.html'}
                  {active ? ' · 当前版本' : ''}
                </>
              )}
            </small>
          </span>
        </button>
        <button className="clone" disabled={busy} onClick={onClone}>
          <CopyPlus />
          克隆
        </button>
      </div>
      {rev.files.some((f) => f.issues) && (
        <details className="checks">
          <summary>
            {rev.files.some((f) => f.issues?.length) ? '试运行发现问题' : '已在桌面和手机宽度试运行'}
            {rev.files.some((f) => f.repaired) ? ' · 已修复' : ''}
          </summary>
          <div>在 960px 和 375px 宽度检查启动报错、常用交互控件和页面横向溢出。具体操作仍需手动试用。</div>
          {rev.files.map((f) => (
            <div key={f.id}>
              方案 {f.opts.variant} · {f.issues?.length ? f.issues.join('、') : '未发现上述问题'}
            </div>
          ))}
        </details>
      )}
    </article>
  )
}
export function Chat({
  project,
  replaying,
  onPlayback,
  showPlan,
  queue,
  paused,
  gameExample,
  enqueue,
  dequeue,
  brief,
  setBrief,
  projects,
  sample,
  available,
  team,
  setTeam,
  teamExample,
  recipient,
  setRecipient,
  open,
  clone,
  tasks,
  setTasks,
  saved,
  target,
  dismissTarget,
  design,
  closeThemes,
  preview,
  edit,
  warn,
  home,
  recent,
  selectProject,
  publish,
  configure,
  mode,
  guest,
  guestUnavailable,
  reconnect,
  reconnecting,
  onlineCodex,
  useLocal,
  model,
  input,
  change,
  send,
  cancel,
  attempt,
  problem,
  clear,
  dual,
  toggle,
  showHistory,
}: Props) {
  const [planning, setPlanning] = useState(false)
  const sound = useCompletionNotice(warn)
  const attachment = useRef<HTMLInputElement>(null)
  const draftRef = useRef(input)
  draftRef.current = input
  const busy = !!attempt
  const pending = attempt ?? project.lastAttempt
  const follow = useRef(true)
  const [above, setAbove] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const file = current(project)
  const remaining = guest?.remaining
  const exhausted = remaining === 0
  const request =
    guest && !exhausted && input.trim() ? deskRequest(input.trim(), file, guest, team, recipient) : undefined
  const teamLock = guest?.trial
    ? '验收邀请仅支持团队模式。'
    : guest && file?.desk
      ? '继续修改会沿用原来的模式。新建项目可切换模式。'
      : undefined
  const remoteTeam = !!guest && team
  const theme = design === 'theme' && !!file
  const landing = home && !brief
  const ready = available && (mode === 'codex' || !!guest?.team)
  const controls: TeamControls = {
    available: ready,
    team: ready && team,
    teamLock,
    usage: guest && deskTeamUsage,
    teamExample,
    recipient: ready && team ? recipient : undefined,
    setRecipient,
    setTeam: (on) => {
      if (busy || teamLock || (on && !ready)) return
      setTeam(on)
      box.current?.focus()
    },
  }
  const queueing = busy && controls.team
  function placeholder() {
    if (queueing) return '按 Return 将消息加入队列'
    if (remoteTeam)
      return file ? '直接描述要修改的功能、交互或外观…' : '描述你想做的应用和使用流程，输入 @ 指定成员…'
    if (guest) return file ? '试试修改颜色、数量或玩法…' : '试试圣诞互动抽奖、计数器或项目看板…'
    if (target) return '描述对所选元素的修改…'
    if (planning) return '描述想法，先确认计划再构建…'
    if (controls.team) return '让智能体团队实现你的想法，输入 @ 指定成员…'
    if (file) return '让智能体实现你的想法…'
    return mode === 'local' ? '描述你的想法，或从下方的本地示例开始…' : '输入想法，描述希望用户能做的事…'
  }
  const usage = guest
    ? guest.public
      ? '免登录 · 无需密钥'
      : '已受邀 · 无需密钥'
    : controls.team
      ? (dual ? '两支团队 · ' : '') + '额外使用本机额度'
      : mode === 'codex'
        ? dual
          ? '并行两版 · 使用本机额度'
          : '使用本机额度'
        : saved
  function fill(value: string) {
    clear()
    change(value)
    box.current?.focus()
  }
  async function attach(file: File) {
    if (file.size > MAX_DESK_PROMPT * 4) return warn('请选用不超过 ' + MAX_DESK_PROMPT + ' 字的文本。')
    try {
      const text = await file.text()
      if (text.includes('\0') || text.includes('�')) return warn('请使用 UTF-8 编码的纯文本。')
      const next = [draftRef.current, text].filter(Boolean).join('\n')
      if (next.length > MAX_DESK_PROMPT) return warn('合并后超过 ' + MAX_DESK_PROMPT + ' 字，请精简后重试。')
      fill(next)
    } catch {
      warn('读取附件失败，请换一个文本文件。')
    }
  }
  function submit() {
    if (!input.trim() || brief || exhausted) return
    if (busy) {
      if (request && 'error' in request) return warn(request.error)
      if (queueing) enqueue(input.trim())
      return
    }
    if (theme) closeThemes()
    const text =
      target && !guest ? input.trim() + '\n目标元素（仅供定位）' + JSON.stringify(target) : input.trim()
    if (text.length > MAX_DESK_PROMPT) return warn('选择的元素也会占用字数，请缩短需求。')
    if (planning || (!guest && !file && shouldClarify(text))) {
      clear()
      setBrief(text)
      change('')
    } else {
      if (controls.team) sound.prepare()
      send(text)
    }
  }
  const recorded = project.versions[project.active]?.recorded
  const trackScroll = useCallback(() => {
    const target = log.current
    if (!target?.clientHeight) return
    follow.current = target.scrollHeight - target.scrollTop - target.clientHeight < 38
    setAbove(!follow.current)
  }, [])
  const toBottom = useCallback(() => {
    const target = log.current!
    target.scrollTop = target.scrollHeight
    trackScroll()
  }, [trackScroll])
  const followProgress = useCallback(() => {
    if (follow.current) toBottom()
    else trackScroll()
  }, [toBottom, trackScroll])
  useLayoutEffect(() => {
    const target = log.current!
    const position = () => {
      if (!target.clientHeight) return
      const timeline =
        recorded && !pending && !brief
          ? target.querySelector<HTMLElement>('article[data-current=true] .timeline')
          : null
      if (timeline) {
        target.scrollTop += timeline.getBoundingClientRect().top - target.getBoundingClientRect().top - 10
        trackScroll()
      } else toBottom()
    }
    position()
    // Restore the reading position when switching panes or crossing a layout breakpoint.
    let width = target.clientWidth
    const observer = new ResizeObserver(() => {
      if (target.clientHeight && (width === 0 || (recorded && width !== target.clientWidth))) position()
      width = target.clientWidth
    })
    observer.observe(target)
    target.addEventListener('toggle', trackScroll, true)
    return () => {
      observer.disconnect()
      target.removeEventListener('toggle', trackScroll, true)
    }
  }, [
    project.id,
    project.versions.length,
    project.active,
    pending?.id,
    recorded,
    theme,
    brief,
    toBottom,
    trackScroll,
  ])
  useEffect(() => {
    const t = box.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = Math.min(150, t.scrollHeight) + 'px'
  }, [input, brief])
  const drawing = project.versions.some((v) => /抽奖|礼盒|抽取奖品/.test(v.originalRequest || v.prompt))
  const suggestions =
    drawing && mode !== 'local'
      ? [
          { name: '添加中奖统计', text: '添加按奖品分类的中奖记录统计，保留原有记录和抽奖方式。' },
          {
            name: '添加音效与静音开关',
            text: '用本机合成的短提示音为开奖增加反馈，提供静音开关并记住选择。',
          },
          { name: '添加分享战绩海报', text: '在中奖结果中增加生成战绩海报的功能，允许预览和保存本地图片。' },
        ]
      : [
          ...(mode !== 'local' && file
            ? [
                project.example === 'coffee'
                  ? { name: '保存冲煮记录', text: '增加冲煮记录，保存当前配方和日期，可再次载入或删除。' }
                  : file.kind === 'travel'
                    ? { name: '添加每日预算', text: '为每一天增加预算和可编辑的花费，合计并提示超支。' }
                    : { name: '优化手机体验', text: '优化手机布局和触控范围，保留桌面视觉与已有功能。' },
              ]
            : []),
          {
            name: file?.opts.dark ? '浅色模式' : '深色模式',
            text: file?.opts.dark ? '改成浅色模式' : '改成深色模式',
          },
          { name: '换个布局', text: '换个布局，保留现有内容' },
          { name: '调整配色', text: file?.opts.accent === '#8152d9' ? '主题色改为蓝色' : '主题色改为紫色' },
        ]
  const steps = file
    ? ([
        ['创建项目', true],
        ['生成可交互预览', true],
        ['继续修改作品', project.versions.length > 1],
        ['发布当前版本', !!file.published],
      ] as const)
    : []
  return (
    <aside
      className={'chat' + (landing ? ' landing' : !file && !queueing ? ' centered' : '')}
      data-replaying={replaying}
    >
      {landing && (
        <>
          <nav className="recents" aria-label="最近项目">
            <button className="current-home" onClick={() => box.current?.focus()}>
              <House />
              首页
            </button>
            <button onClick={projects}>
              <Folders />
              项目
            </button>
            <button onClick={sample}>
              <Coffee />
              执行过程示例
            </button>
            <button onClick={teamExample}>
              <UsersRound />
              团队协作实例
            </button>
            <button onClick={() => gameExample('winter-fast')}>
              <Zap />
              极速开盒实例
            </button>
            <button onClick={() => gameExample('panorama-hd')}>
              <ImageUpscale />
              高清全景实例
            </button>
            <button onClick={() => gameExample('panorama')}>
              <GalleryHorizontal />
              全景开盒实例
            </button>
            <button onClick={() => gameExample('unbox')}>
              <PackageOpen />
              开盒动画实例
            </button>
            <button onClick={() => gameExample('layers')}>
              <Layers />
              分层抽奖实例
            </button>
            <button onClick={() => gameExample('christmas-ai')}>
              <Images />
              团队生图实例
            </button>
            <button onClick={() => gameExample('christmas')}>
              <Gift />
              圣诞抽奖实例
            </button>
            <button onClick={configure}>
              <SlidersHorizontal />
              模型与连接
            </button>
            <h2>最近</h2>
            {recent.map((p) => (
              <button key={p.id} onClick={() => selectProject(p)}>
                <Folder />
                <span>{p.name}</span>
              </button>
            ))}
          </nav>
          <div className="welcome">
            <TeamFaces />
            <h1>你今天会构建什么？</h1>
            {onlineCodex && (
              <a className="codex-home" href={onlineCodex} target="_blank" rel="noopener noreferrer">
                打开云端工作台，体验 Codex 生成与生图 <ArrowUpRight />
              </a>
            )}
          </div>
        </>
      )}
      {theme && (
        <Suspense fallback={<div className="opening">正在打开主题…</div>}>
          <Themes key={file.id} file={file} close={closeThemes} preview={preview} apply={edit} />
        </Suspense>
      )}
      {file && !theme && !replaying && !queueing && tasks !== 'closed' && (
        <div className={'tasks ' + tasks}>
          <div>
            <button
              onClick={() => setTasks(tasks === 'open' ? 'pill' : 'open')}
              aria-expanded={tasks === 'open'}
            >
              <b>持续构建</b>
              <span>
                {steps.map(([name, done]) => (
                  <i key={name} className={done ? 'done' : ''} />
                ))}
              </span>
              {steps.filter(([, v]) => v).length} / {steps.length}
            </button>
            <button aria-label="隐藏任务" onClick={() => setTasks('closed')}>
              <X />
            </button>
          </div>
          {tasks === 'open' &&
            steps.map(([name, done], i) => (
              <button
                key={name}
                disabled={busy}
                onClick={() => {
                  setTasks('pill')
                  if (i === 3) publish()
                  else if (i === 2) box.current?.focus()
                  else if (i === 1) open(project.active)
                  else showHistory()
                }}
              >
                {done ? <CheckCircle2 /> : <Circle />}
                {name}
              </button>
            ))}
        </div>
      )}
      <div className={'conversation' + (theme || landing ? ' concealed' : '')}>
        <div className="messages" ref={log} onScroll={trackScroll} aria-live="polite">
          <div className="message-date">
            {new Date(project.versions[0]?.time || project.updated).toLocaleDateString('zh-CN', {
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}
          </div>
          {project.versions.slice(0, replaying ? project.active + 1 : undefined).map((v, i) => (
            <Message
              rev={v}
              onPlayback={project.active === i && !busy ? onPlayback : undefined}
              showPlan={!busy ? showPlan : undefined}
              trackScroll={trackScroll}
              key={v.id}
              index={i}
              active={project.active === i}
              onOpen={() => open(i)}
              onClone={() => clone(i)}
              busy={busy}
            />
          ))}
          {brief && (
            <article>
              <Prompt text={brief} recipient={controls.recipient} />
              <Plan
                key={brief}
                prompt={brief}
                mode={remoteTeam ? 'freeform' : mode === 'local' ? 'local' : 'guided'}
                hasFile={!!file}
                cancel={() => {
                  setBrief('')
                  change(brief)
                  dismissTarget()
                }}
                confirm={(text) => {
                  setBrief('')
                  dismissTarget()
                  change(text)
                  if (controls.team) sound.prepare()
                  send(text, brief)
                }}
              />
            </article>
          )}
          {pending && !brief && !replaying && (
            <article key={pending.id}>
              <Prompt
                text={pending.prompt}
                originalRequest={pending.originalRequest}
                recipient={pending.recipient}
              />
              <Timeline
                runs={pending.runs}
                model={model}
                live={busy}
                onPlan={busy || file ? showPlan : undefined}
                initiallyOpen
                onResize={followProgress}
              />
            </article>
          )}
        </div>
        {above && (
          <button className="latest" aria-label="回到最新消息" onClick={toBottom}>
            <ArrowDown />
          </button>
        )}
      </div>
      <div className="compose" hidden={replaying}>
        {brief && (
          <div className="plan-mode">
            {controls.team && <TeamStrip {...controls} />}
            <div className="plan-bar">
              <button className="model" aria-label="选择模型" onClick={configure}>
                {model}
                <ChevronDown />
              </button>
              <small>{controls.team ? '团队模式 · ' + usage : '单人模式 · 确认后构建'}</small>
            </div>
          </div>
        )}
        {!brief && (
          <>
            {problem && (
              <div role="alert" className="problem">
                <CircleAlert />
                <span>{problem}</span>
                {guest && (
                  <button className="try-local" onClick={useLocal}>
                    切换到本地引擎
                  </button>
                )}
                <button aria-label="关闭提示" onClick={clear}>
                  <X />
                </button>
              </div>
            )}
            {project.example === 'christmas' && !busy && !theme && project.active < 2 && (
              <button className="restore-info" onClick={() => open(project.active === 1 ? 0 : 1)}>
                <Gift /> {project.active === 1 ? '查看第一版团队回放' : '试玩三色礼盒精修版'}
              </button>
            )}
            {project.example === 'layers' && recorded && !busy && !theme && (
              <button
                className="restore-info"
                onClick={() => (project.active === 0 ? gameExample('layers') : open(0))}
              >
                <Layers /> {project.active === 0 ? '查看团队修复版' : '查看首次分层生图回放'}
              </button>
            )}
            {file &&
              !busy &&
              project.active !== project.versions.length - 1 &&
              !(recorded && mode === 'local') && (
                <button className="restore-info" onClick={showHistory}>
                  <Check />
                  正在编辑 v{project.active + 1}，修改将另存为新版本
                </button>
              )}
            {!theme &&
              (file && !file.kind && mode === 'local' && !busy ? (
                <div className="suggest">
                  <button onClick={configure}>
                    <Bot />
                    连接模型继续编辑
                  </button>
                  <button onClick={showHistory}>查看版本</button>
                </div>
              ) : (
                file &&
                !busy && (
                  <div className="suggest">
                    {suggestions.map((s) => (
                      <button
                        key={s.name}
                        onClick={() => {
                          change(s.text)
                          box.current?.focus()
                        }}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                )
              ))}
            {[paused, queue].map(
              (items, group) =>
                items.length > 0 && (
                  <div className="queued-list" key={group}>
                    <small>
                      {group === 0
                        ? '已暂停 · 点击取回草稿'
                        : guest
                          ? '将按顺序执行 · 每次使用 1 次体验额度'
                          : '将按顺序执行 · 继续使用本机额度'}
                    </small>
                    {items.map((text, i) => (
                      <div className="queued-message" key={i}>
                        <span>{i + 1}</span>
                        <button
                          title={text}
                          disabled={busy}
                          onClick={() => {
                            if (input.length + text.length + Number(!!input) > MAX_DESK_PROMPT)
                              return warn('请先清空当前输入再取回。')
                            fill([input, text].filter(Boolean).join('\n'))
                            dequeue(i, group === 0)
                          }}
                        >
                          {text}
                        </button>
                        <button aria-label="移出队列" onClick={() => dequeue(i, group === 0)}>
                          <X />
                        </button>
                      </div>
                    ))}
                  </div>
                ),
            )}
            {!busy && !theme && !replaying && sound.notice}
            <div className={'input-card' + (queueing ? ' in-progress' : '')}>
              <div className="model-row">
                <button
                  className="model"
                  disabled={busy}
                  onClick={configure}
                  aria-label="选择模型"
                  title={model}
                >
                  {mode === 'local' ? <Laptop /> : <Bot />}
                  <span>{model}</span>
                  <ChevronDown />
                </button>
                <small>{usage}</small>
              </div>
              <div className="composer">
                {target && !guest && (
                  <div className="target-chip" title={target.selector}>
                    <MousePointerSquareDashed />
                    <span>
                      {target.label} · {target.text || target.selector}
                    </span>
                    <button aria-label="移除元素" onClick={dismissTarget}>
                      <X />
                    </button>
                  </div>
                )}
                <TeamPicker
                  controls={controls}
                  field={box}
                  input={input}
                  busy={busy}
                  queueing={queueing}
                  update={(text) => {
                    clear()
                    change(text)
                  }}
                  submit={submit}
                  placeholder={placeholder()}
                />
                <div className="actions">
                  <input
                    hidden
                    ref={attachment}
                    type="file"
                    accept=".txt,.md,.csv,.json"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) void attach(f)
                    }}
                  />
                  <Menu label="更多输入选项" trigger={<Plus />} side="up plus" disabled={busy}>
                    <TeamMenu {...controls} />
                    {(ready || sound.enabled) && sound.setting}
                    <button onClick={() => attachment.current?.click()}>
                      <Paperclip />
                      导入文本附件
                    </button>
                    <button disabled={remoteTeam} onClick={toggle}>
                      <Columns2 />
                      双方案{dual && <Check />}
                    </button>
                    <button onClick={configure}>
                      <SlidersHorizontal />
                      模型与连接
                    </button>
                  </Menu>
                  <Menu
                    label="选择构建模式"
                    disabled={busy}
                    side="up modes"
                    trigger={
                      <>
                        {planning ? '计划' : '构建'}
                        <ChevronDown />
                      </>
                    }
                  >
                    <button aria-label="构建" onClick={() => setPlanning(false)}>
                      <Hammer />
                      <span>
                        构建<small>直接生成或修改作品</small>
                      </span>
                      {!planning && <Check />}
                    </button>
                    <button aria-label="计划" onClick={() => setPlanning(true)}>
                      <ClipboardList />
                      <span>
                        计划<small>先澄清需求，确认后再构建</small>
                      </span>
                      {planning && <Check />}
                    </button>
                  </Menu>
                  <button
                    className="dual"
                    disabled={busy || remoteTeam}
                    title={remoteTeam ? '远程团队每次生成一个方案' : '一次生成两种设计，可并排对比'}
                    aria-pressed={dual}
                    onClick={toggle}
                  >
                    <Columns2 />
                    双方案
                  </button>
                  {queueing && !exhausted && input.trim() && (
                    <button className="queue-add" onClick={submit} aria-label="加入队列">
                      加入队列
                    </button>
                  )}
                  {busy ? (
                    <button className="send" aria-label="停止生成" onClick={cancel}>
                      <Square size={14} fill="currentColor" />
                    </button>
                  ) : (
                    <button
                      className="send"
                      aria-label="发送需求"
                      title="发送 (Enter)"
                      disabled={!input.trim() || exhausted}
                      onClick={submit}
                    >
                      <ArrowUp />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
      {!replaying && guest && (
        <small className="guest-help">
          {request &&
            !problem &&
            ('error' in request ? (
              <strong className="desk-unsupported">{request.error}</strong>
            ) : !request.team ? (
              <strong>将交给 Codex 的任务为「{request.prompt}」</strong>
            ) : null)}
          <span>
            {controls.team
              ? '主理人的 Mac 与 Codex 会收到' +
                (brief ? '确认后的计划' : '需求原文') +
                '，可为多人应用生成后端并接入云数据库。' +
                deskTeamUsage
              : '演示会将支持的任务类型、参数和本次上版网页发送到主理人的 Mac 与 Codex。'}
            <b>请勿输入敏感信息。</b>
          </span>
          <span>
            {guest.trial
              ? guest.trialRetry
                ? '验收专用 · 2 次团队任务和 1 次补测。'
                : '验收专用 · 共 2 次团队任务。'
              : '每人每天最多 6 次，全站 24 次，UTC 00:00 刷新。'}
            {dual && <b>双方案用 2 次。</b>}
            {remaining !== undefined && <b role="status">剩余 {remaining} 次。</b>}
          </span>
          {exhausted && !busy && !problem && (
            <span>
              {guest.trial ? '验收额度已用完。' : '今日额度已用完，重置后请刷新页面。'}
              <button type="button" onClick={useLocal}>
                切换到本地引擎
              </button>
            </span>
          )}
        </small>
      )}
      {!replaying && guestUnavailable && (
        <small className="guest-help">
          <span>{guestUnavailable}</span>
          <button type="button" onClick={reconnect} disabled={busy || reconnecting}>
            {reconnecting ? '正在连接…' : '重新连接'}
          </button>
        </small>
      )}
      {landing && (
        <div className="examples">
          {guest
            ? [
                ...(remoteTeam ? ['多人活动报名'] : []),
                labels.fusion,
                '圣诞互动抽奖小游戏',
                '计数器',
                '项目看板',
              ].map((idea) => (
                <button
                  key={idea}
                  onClick={() =>
                    fill(
                      idea === '多人活动报名'
                        ? '用 React 做一个多人共享的周末徒步报名页，使用云数据库，限 8 个名额。填写昵称报名，实时显示名单和剩余名额。每个浏览器只能报名一次，只能取消自己的报名。初始名单为空。'
                        : idea === labels.fusion
                          ? ideas.fusion
                          : '做一个' + idea,
                    )
                  }
                >
                  {idea}
                </button>
              ))
            : kinds.map((k) => (
                <button key={k} onClick={() => fill(ideas[k])}>
                  {labels[k]}
                </button>
              ))}
        </div>
      )}
    </aside>
  )
}
