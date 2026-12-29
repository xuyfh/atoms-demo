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
  UsersRound,
  Wrench,
} from 'lucide-react'
import type { Run, Step } from './model'
import { members, type Actor } from './team'
import { MemberFace } from './TeamFaces'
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
  delegate: UsersRound,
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

function groupSteps(steps: Step[], team: boolean) {
  const groups: Step[][] = []
  for (const step of steps) {
    const last = groups.at(-1)
    // Only consecutive events share a turn, so overlapping assignments retain their start order.
    if (last && (team ? last[0].actor === step.actor : last[0].kind === step.kind && step.kind !== 'message'))
      last.push(step)
    else groups.push([step])
  }
  return groups
}

function headlineFor(steps: Step[]) {
  return (
    steps.find((step) => step.status === 'running') ??
    steps.find((step) => step.status !== 'done') ??
    steps[0]
  )
}

function StepGroup({ steps }: { steps: Step[] }) {
  const first = steps[0]
  if (first.kind === 'message')
    return (
      <li className="timeline-message" data-step-id={first.id} data-kind="message">
        {first.title}
      </li>
    )
  const Icon = icons[first.kind]
  const headline = headlineFor(steps)
  const status = headline.status
  return (
    <li data-status={status} data-kind={first.kind} data-step-id={first.id}>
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

function actorName(actor?: Actor) {
  return actor ? members[actor].name : '系统检查'
}

function TeamStatus({ run }: { run: Run }) {
  const participants = [...new Set(run.steps.flatMap((step) => (step.actor ? [step.actor] : [])))]
  const pending = run.steps.filter((step) => step.status === 'running')
  // The parent CLI turn can span the lifetime of several parallel tasks.
  const work = pending.filter((step) => step.kind !== 'session' && step.kind !== 'generate')
  const current = [...new Set((work.length ? work : pending).map((step) => step.actor))]
  const active = run.status === 'running' && current.length > 0
  const names = active ? current.map(actorName).join('、') : '团队协作'
  const status =
    run.status === 'running' ? (current.length > 1 ? '并行工作中' : '工作中') : states[run.status].label
  return (
    <div className="team-status" data-status={run.status}>
      <div className="team-portraits" aria-hidden="true">
        {participants.map((actor) => (
          <span key={actor} title={actorName(actor)} data-active={active && current.includes(actor)}>
            <MemberFace actor={actor} />
          </span>
        ))}
      </div>
      <strong title={names}>{names}</strong>
      <span className="timeline-state">{status}</span>
    </div>
  )
}

function TeamTurn({ steps }: { steps: Step[] }) {
  const [open, setOpen] = useState(true)
  const contentId = useId()
  const { actor } = steps[0]
  const count = steps.filter((step) => step.kind !== 'message').length
  const { status } = headlineFor(steps)
  const Icon = states[status].icon
  return (
    <li className="team-turn" data-actor={actor ?? 'system'} data-status={status}>
      <button
        className="team-turn-toggle"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen(!open)}
      >
        {actor ? <MemberFace actor={actor} /> : <MonitorCheck aria-hidden="true" className="team-system" />}
        <b>{actorName(actor)}</b>
        {actor && <span className="team-role">{members[actor].role}</span>}
        <span className="team-turn-state">
          {!!count && count + ' 步'}
          <Icon aria-label={states[status].label} />
        </span>
        <ChevronDown aria-hidden="true" />
      </button>
      <ol id={contentId} className="timeline-steps" hidden={!open}>
        {steps.map((step) => (
          <StepGroup key={step.id} steps={[step]} />
        ))}
      </ol>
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
    if (playing) {
      const last = root.current?.querySelector('.timeline-body > ol > li:last-child')
      const tail = last?.querySelector('ol:not([hidden]) > li:last-child') ?? last
      tail?.scrollIntoView({ block: 'nearest' })
    }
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
  const team = run.steps.some((step) => step.actor)
  const Status = states[run.status].icon
  const count = run.steps.filter(
    (step) => step.kind !== 'message' && (step.status === 'done' || step.status === 'failed'),
  ).length
  return (
    <div className="timeline" ref={root} data-playing={playing} data-recorded={recorded} data-team={team}>
      <div className="timeline-agent">
        {team ? (
          <TeamStatus run={run} />
        ) : (
          <>
            <img src="./engineer.svg" alt="" />
            <b title={agent}>{isCodex ? 'Alex' : agent}</b>
            <span>工程师</span>
          </>
        )}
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
                aria-pressed={item === source}
                title={'方案 ' + item.variant + ' · ' + states[item.status].label}
                data-status={item.status}
                onClick={() => {
                  seek(undefined)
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
          {groupSteps(run.steps, team).map((steps) =>
            team ? (
              <TeamTurn key={steps[0].id} steps={steps} />
            ) : (
              <StepGroup key={steps[0].id} steps={steps} />
            ),
          )}
        </ol>
      </div>
    </div>
  )
}
