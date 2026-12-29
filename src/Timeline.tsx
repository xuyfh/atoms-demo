import { useEffect, useId, useRef, useState } from 'react'
import {
  Blocks,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleStop,
  CodeXml,
  File,
  FilePenLine,
  LoaderCircle,
  MonitorCheck,
  Play,
  Square,
  SquareTerminal,
  Wrench,
} from 'lucide-react'
import type { Run, Step } from './model'
import './timeline.css'

type Props = {
  runs: Run[]
  model: string
  live: boolean
  selected?: Run['variant']
  initiallyOpen?: boolean
  recorded?: boolean
  onResize?: () => void
}

const states = {
  running: { icon: LoaderCircle, label: '处理中' },
  done: { icon: CircleCheck, label: '已完成' },
  failed: { icon: CircleAlert, label: '失败' },
  cancelled: { icon: CircleStop, label: '已停止' },
}

const icons = {
  session: SquareTerminal,
  command: SquareTerminal,
  tool: Blocks,
  read: File,
  write: FilePenLine,
  generate: CodeXml,
  check: MonitorCheck,
  repair: Wrench,
}

function duration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 1) return '不到 1 秒'
  if (seconds < 60) return seconds + ' 秒'
  if (seconds % 60 === 0) return seconds / 60 + ' 分钟'
  return Math.floor(seconds / 60) + ' 分 ' + (seconds % 60) + ' 秒'
}

function Elapsed({ run, position }: { run: Run; position?: number }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (run.status !== 'running' || position !== undefined) return
    const timer = window.setInterval(() => tick(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [run.status, position !== undefined])
  if (run.status !== 'running' && run.ended === undefined) return null
  return (
    <span role="timer" aria-live="off">
      {duration((position ?? run.ended ?? now) - run.started)}
    </span>
  )
}

function groupSteps(steps: Step[]) {
  const groups: Step[][] = []
  for (const step of steps) {
    const last = groups.at(-1)
    if (last?.[0].kind === step.kind && step.kind !== 'message') last.push(step)
    else groups.push([step])
  }
  return groups
}

function StepGroup({ steps }: { steps: Step[] }) {
  const first = steps[0]
  if (first.kind === 'message') return <li className="timeline-message">{first.title}</li>
  const Icon = icons[first.kind]
  const headline =
    steps.find((step) => step.status === 'running') ?? steps.find((step) => step.status !== 'done') ?? first
  const status = headline.status
  return (
    <li data-status={status}>
      <details className="timeline-action">
        <summary>
          <Icon aria-hidden="true" />
          <span className="timeline-title">{headline.title}</span>
          {status !== 'done' && <span className="timeline-state">{states[status].label}</span>}
          <span className={steps.length > 1 ? 'timeline-more' : undefined}>
            {steps.length > 1 && (
              <>
                <span>显示 {steps.length - 1} 个更多</span>
                <span>收起</span>
              </>
            )}
            <ChevronDown aria-hidden="true" />
          </span>
        </summary>
        {steps.map((step) => (
          <div key={step.id} className="timeline-detail" data-status={step.status}>
            {(headline !== first || step !== first) && <b>{step.title}</b>}
            {step.detail && <div>{step.detail}</div>}
            <span className="timeline-state">{states[step.status].label}</span>
            {step.ended !== undefined && ' · ' + duration(step.ended - step.at)}
          </div>
        ))}
      </details>
    </li>
  )
}

// Reconstruct only what was known at the selected instant in the recorded sample.
function atPosition(run: Run, position: number): Run {
  return {
    ...run,
    status: 'running',
    ended: undefined,
    steps: run.steps
      .filter((s) => s.at <= position)
      .map((s) =>
        s.ended !== undefined && s.ended > position
          ? { ...s, status: 'running', ended: undefined, detail: undefined }
          : s,
      ),
  }
}

export function Timeline({ runs, model, live, selected, initiallyOpen, onResize, recorded }: Props) {
  const [variant, select] = useState(selected)
  const [open, setOpen] = useState<boolean>()
  const expanded = open ?? (live || !!initiallyOpen)
  const contentId = useId()
  const root = useRef<HTMLDivElement>(null)
  const source = runs.find((item) => item.variant === variant) ?? runs[0]
  const [position, seek] = useState<number>()
  const playing = position !== undefined
  const run = playing ? atPosition(source, position) : source
  useEffect(() => {
    if (!playing || !source.ended || !recorded) {
      seek(undefined)
      return
    }
    const start = performance.now()
    const timer = window.setInterval(() => {
      const next = source.started + (performance.now() - start) * 4
      seek(next >= source.ended! ? undefined : next)
    }, 80)
    return () => clearInterval(timer)
  }, [playing, source, recorded])
  useEffect(() => {
    if (playing) root.current?.querySelector('li:last-child')?.scrollIntoView({ block: 'nearest' })
  }, [playing, run?.steps.length])
  useEffect(() => select(selected), [selected])
  useEffect(() => {
    if (!root.current || !onResize) return
    const observer = new ResizeObserver(() => onResize())
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [live, onResize])

  if (!run) return null
  const agent = run.model ?? model
  const isCodex = agent === 'Codex CLI' || agent === 'Codex CLI · 回放'
  const Status = states[run.status].icon
  const count = run.steps.filter(
    (step) => step.kind !== 'message' && (step.status === 'done' || step.status === 'failed'),
  ).length
  return (
    <div className="timeline" ref={root} data-playing={playing} data-recorded={recorded}>
      <div className="timeline-agent">
        <img src="./engineer.svg" alt="" />
        <b title={agent}>{isCodex ? 'Alex' : agent}</b>
        <span>工程师</span>
        {isCodex && <small className="timeline-source">{agent}</small>}
        {recorded && source.ended && (
          <button
            className="timeline-replay"
            onClick={() => {
              setOpen(true)
              seek(playing ? undefined : source.started)
            }}
          >
            {playing ? (
              <>
                <Square /> 结束回放
              </>
            ) : (
              <>
                <Play /> 4× 回放
              </>
            )}
          </button>
        )}
        {runs.length > 1 && (
          <div className="timeline-switch" role="group" aria-label="执行记录">
            {runs.map((item) => (
              <button
                key={item.variant}
                aria-label={'查看方案 ' + item.variant + ' 的执行过程'}
                aria-pressed={item === run}
                title={'方案 ' + item.variant + ' · ' + states[item.status].label}
                data-status={item.status}
                onClick={() => {
                  select(item.variant)
                  setOpen(true)
                }}
              >
                {item.variant}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="timeline-body">
        <div className="timeline-overview" data-status={run.status}>
          <button
            className="timeline-toggle"
            aria-expanded={expanded}
            aria-label={run.status === 'running' && count ? '正在处理，已处理 ' + count + ' 步' : undefined}
            aria-controls={contentId}
            onClick={() => {
              setOpen(!expanded)
              seek(undefined)
            }}
          >
            <Status aria-hidden="true" />
            {run.status === 'failed' && '执行失败 · '}
            {run.status === 'cancelled' && '已停止 · '}
            {run.status === 'running' && !count ? '正在处理' : '已处理 ' + count + ' 步'}
            <ChevronDown aria-hidden="true" />
          </button>
          <Elapsed run={run} position={position} />
        </div>
        <ol className="timeline-steps" id={contentId} hidden={!expanded} key={run.variant}>
          {groupSteps(run.steps).map((steps) => (
            <StepGroup key={steps[0].id} steps={steps} />
          ))}
        </ol>
      </div>
    </div>
  )
}
