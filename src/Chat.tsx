import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleAlert,
  Columns2,
  FileCode2,
  MessageSquareText,
  Plus,
  Square,
  SwatchBook,
  Moon,
  Sun,
  LayoutTemplate,
  Laptop,
  Bot,
  X,
} from 'lucide-react'
import { Timeline } from './Timeline'
import { current, type Attempt, type Project, type Revision, type Mode } from './model'
interface Props {
  project: Project
  open: (i: number) => void
  create: () => void
  configure: () => void
  mode: Mode
  model: string
  input: string
  change: (s: string) => void
  send: (s: string) => void
  cancel: () => void
  attempt?: Attempt
  problem: string
  clear: () => void
  dual: boolean
  toggle: () => void
  showHistory: () => void
}
function Prompt({ text }: { text: string }) {
  return (
    <div className="bubble">
      {text.length > 100 ? (
        <details>
          <summary>{text.slice(0, 34)}…</summary>
          {text}
        </details>
      ) : (
        text
      )}
    </div>
  )
}
function Message({
  rev,
  trackScroll,
  index,
  onOpen,
  active,
  busy,
}: {
  rev: Revision
  trackScroll: () => void
  index: number
  onOpen: () => void
  active: boolean
  busy: boolean
}) {
  const file = rev.files[rev.chosen]
  return (
    <article data-current={active}>
      <Prompt text={rev.prompt} />
      {rev.runs?.length ? (
        <Timeline
          runs={rev.runs}
          model={file.model}
          selected={file.opts.variant}
          live={false}
          onResize={trackScroll}
          recorded={rev.recorded && !busy}
          initiallyOpen={active && rev.recorded}
        />
      ) : (
        <div className="byline">
          <img src="./mark.svg" alt="" />
          Forma <small>{file.model}</small>
        </div>
      )}
      <p>{rev.summary}</p>
      <button className="artifact" onClick={onOpen} disabled={busy}>
        <span className="file-icon">
          <FileCode2 />
        </span>
        <span>
          <b>{file.title}</b>
          <small>
            v{index + 1} {rev.files.length > 1 ? ' · 2 个方案' : ' · index.html'}
            {active ? ' · 当前版本' : ''}
          </small>
        </span>
        <ArrowUpRight />
      </button>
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
  open,
  create,
  configure,
  mode,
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
  const busy = !!attempt
  const pending = attempt ?? project.lastAttempt
  const follow = useRef(true)
  const [above, setAbove] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const file = current(project)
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
        recorded && !pending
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
  }, [project.id, project.versions.length, project.active, pending?.id, recorded, toBottom, trackScroll])
  useEffect(() => {
    const t = box.current!
    t.style.height = 'auto'
    t.style.height = Math.min(150, t.scrollHeight) + 'px'
  }, [input])
  const suggestions = [
    {
      name: file?.opts.dark ? '浅色模式' : '深色模式',
      text: file?.opts.dark ? '改成浅色模式' : '改成深色模式',
      icon: file?.opts.dark ? <Sun /> : <Moon />,
    },
    { name: '换个布局', text: '换个布局，保留现有内容', icon: <LayoutTemplate /> },
    {
      name: '调整配色',
      text: file?.opts.accent === '#8152d9' ? '主题色改为蓝色' : '主题色改为紫色',
      icon: <SwatchBook />,
    },
  ]
  return (
    <aside className="chat">
      <div className="chat-head">
        <MessageSquareText />
        创作对话
        <button
          className="new-project"
          aria-label="新建项目"
          title="新建项目"
          onClick={create}
          disabled={busy}
        >
          <Plus />
          新建项目
        </button>
      </div>
      <div className="conversation">
        <div className="messages" ref={log} onScroll={trackScroll} aria-live="polite">
          {!file && !pending && (
            <div className="intro">
              <div className="byline">
                <img src="./mark.svg" alt="" />
                Forma
              </div>
              <p>描述你希望用户能做的事，生成后可以直接试用并继续修改。</p>
              <p>
                {mode === 'local'
                  ? '本地支持旅行、看板、计时、记账和打卡。想做其他应用，可以连接大模型。'
                  : '已连接模型。试试描述一个具体场景，并指定你想要的配色和交互。'}
              </p>
            </div>
          )}
          {project.versions.map((v, i) => (
            <Message
              rev={v}
              trackScroll={trackScroll}
              key={v.id}
              index={i}
              active={project.active === i}
              onOpen={() => open(i)}
              busy={busy}
            />
          ))}
          {pending && (
            <article key={pending.id}>
              <Prompt text={pending.prompt} />
              <Timeline
                runs={pending.runs}
                model={model}
                live={busy}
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
      <div className="compose">
        {problem && (
          <div role="alert" className="problem">
            <CircleAlert />
            <span>{problem}</span>
            <button aria-label="关闭提示" onClick={clear}>
              <X />
            </button>
          </div>
        )}
        {file && !busy && project.active !== project.versions.length - 1 && (
          <button className="restore-info" onClick={showHistory}>
            <Check />
            正在编辑 v{project.active + 1}，修改将另存为新版本
          </button>
        )}
        {file && !file.kind && mode === 'local' && !busy ? (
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
                  {s.icon}
                  {s.name}
                </button>
              ))}
            </div>
          )
        )}
        {mode === 'codex' && (
          <small className="usage">
            {dual ? 'Codex 将并行生成两版，使用本机账号额度。' : '使用本机 Codex 额度，最长等待 10 分钟。'}
          </small>
        )}
        <div className="composer">
          <textarea
            ref={box}
            aria-label="应用需求"
            rows={2}
            maxLength={4000}
            value={input}
            disabled={busy}
            onChange={(e) => {
              clear()
              change(e.target.value)
            }}
            placeholder={file ? '描述下一步想修改的内容…' : '描述你想生成的应用…'}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) {
                e.preventDefault()
                if (input.trim()) send(input)
              }
            }}
          />
          <div className="actions">
            <button className="model" disabled={busy} onClick={configure} aria-label="选择模型" title={model}>
              {mode === 'local' ? <Laptop /> : <Bot />}
              <span>{model}</span>
              <ChevronDown />
            </button>
            <button
              className="dual"
              disabled={busy}
              title="一次生成两种设计，可并排对比"
              aria-pressed={dual}
              onClick={toggle}
            >
              <Columns2 />
              双方案
            </button>
            {busy ? (
              <button className="send" aria-label="停止生成" onClick={cancel}>
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button
                className="send"
                aria-label="发送需求"
                title="发送 (Enter)"
                disabled={!input.trim()}
                onClick={() => send(input)}
              >
                <ArrowUp />
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  )
}
