import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  Blocks,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleStop,
  ClipboardPlus,
  ChevronRight,
  CodeXml,
  File,
  FilePenLine,
  Image,
  ImageOff,
  LoaderCircle,
  MonitorCheck,
  Pause,
  Play,
  Square,
  SquareTerminal,
  UsersRound,
  Wrench,
} from 'lucide-react'
import type { GeneratedImage, Run, Step } from './model'
import { members, type Actor } from './team'
import { MemberFace } from './TeamFaces'
import { Artwork } from './Dialogs'
import './timeline.css'

export type Playback = { run: Run; pause: () => void }

type Props = {
  runs: Run[]
  model: string
  live: boolean
  selected?: Run['variant']
  initiallyOpen?: boolean
  recorded?: boolean
  onResize?: () => void
  onPlan?: (run: Run) => void
  onSelectRecording?: () => void
  onPlayback?: (playback?: Playback) => void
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
  image: Image,
  read: File,
  write: FilePenLine,
  generate: CodeXml,
  check: MonitorCheck,
  repair: Wrench,
  delegate: UsersRound,
  plan: ClipboardPlus,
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

function groupSteps(steps: Step[], by: 'actor' | 'kind') {
  const groups: Step[][] = []
  for (const step of steps) {
    const last = groups.at(-1)
    // Only consecutive events share a turn, so overlapping assignments retain their start order.
    if (
      last &&
      last[0][by] === step[by] &&
      (by === 'actor' || (step.kind !== 'message' && step.kind !== 'plan' && step.kind !== 'image'))
    )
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

function TimelineImage({ image }: { image: GeneratedImage }) {
  const [failed, setFailed] = useState(false)
  return failed ? (
    <ImageOff aria-label="图片无法预览" />
  ) : (
    <img
      className="timeline-image"
      data-sheet={!!image.columns}
      alt=""
      src={image.src}
      onError={() => setFailed(true)}
    />
  )
}

type StepProps = { steps: Step[]; openPlan?: () => void; pause?: () => void }

function StepGroup({ steps, openPlan, pause }: StepProps) {
  const first = steps[0]
  if (first.kind === 'message')
    return (
      <li className="timeline-message" data-step-id={first.id} data-kind="message">
        {first.title}
      </li>
    )
  if (first.kind === 'plan' && openPlan) {
    return (
      <li data-step-id={first.id} data-status={first.status} data-kind="plan">
        <button className="team-plan-action" onClick={openPlan} title="查看计划器">
          <ClipboardPlus aria-hidden="true" />
          {first.title}
          <ChevronRight aria-hidden="true" />
        </button>
      </li>
    )
  }
  const Icon = icons[first.kind]
  const headline = headlineFor(steps)
  const status = headline.status
  return (
    <li
      data-status={status}
      data-kind={first.kind}
      data-step-id={first.id}
      data-layer={headline.image?.layer}
    >
      <details className="timeline-action">
        <summary>
          {headline.image?.src ? <TimelineImage image={headline.image} /> : <Icon aria-hidden="true" />}
          <span className="timeline-title">
            {headline.title}
            {headline.image?.columns &&
              headline.image.rows &&
              ' · ' + headline.image.columns * headline.image.rows + ' 格'}
          </span>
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
          <div
            key={step.id}
            className="timeline-detail"
            data-status={step.status}
            data-step-id={step === first ? undefined : step.id}
          >
            {(headline !== first || step !== first) && <b>{step.title}</b>}
            {step.image?.src && <Artwork image={step.image} pause={pause} />}
            {step.detail && <div>{step.detail}</div>}
            {step.tasks?.map((task) => (
              <div key={task.actor}>
                {actorName(task.actor)} · {task.title}
              </div>
            ))}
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

function TeamActivity({ run }: { run: Run }) {
  const pending = run.steps.filter((step) => step.status === 'running')
  const work = pending.filter((step) => step.kind !== 'session' && step.kind !== 'generate')
  const current = [...new Set((work.length ? work : pending).map((step) => step.actor))]
  return (
    <div className="team-status" data-status="running" role="status">
      <LoaderCircle aria-hidden="true" />
      {current.length > 0 && <span>{current.map(actorName).join('、')}</span>}
      <span>{current.length > 1 ? '并行工作中' : '工作中'}</span>
    </div>
  )
}

function TeamTurn({ steps, openPlan, pause }: StepProps) {
  const [open, setOpen] = useState(true)
  const contentId = useId()
  const { actor } = steps[0]
  const { status } = headlineFor(steps)
  const Icon = states[status].icon
  const operations = steps.filter((step) => step.kind !== 'message')
  const count = operations.filter((step) => step.status === 'done' || step.status === 'failed').length
  const label = count ? '已处理 ' + count + ' 步' : status === 'cancelled' ? '已停止' : '工作流程'
  // Submitted results and assignments stay legible even with tool details closed.
  const actions = operations.length ? steps.filter((step) => !step.handoff) : []
  const assignments = steps.find((step) => step.kind === 'plan')?.tasks
  return (
    <li className="team-turn" data-actor={actor ?? 'system'} data-status={status}>
      <div className="team-author">
        {actor ? <MemberFace actor={actor} /> : <MonitorCheck aria-hidden="true" className="team-system" />}
        <span>{actorName(actor)}</span>
        {actor && <span className="team-role">{members[actor].role}</span>}
      </div>
      <div className="team-contribution">
        {actions.length > 0 && (
          <>
            <button
              className="team-turn-toggle"
              aria-label={actorName(actor) + ' · ' + label}
              aria-expanded={open}
              aria-controls={contentId}
              onClick={() => setOpen(!open)}
            >
              <Icon aria-label={states[status].label} />
              {label}
              <ChevronDown aria-hidden="true" />
            </button>
            <ol id={contentId} className="timeline-steps" hidden={!open}>
              {groupSteps(actions, 'kind').map((group) => (
                <StepGroup key={group[0].id} steps={group} openPlan={openPlan} pause={pause} />
              ))}
            </ol>
          </>
        )}
        {assignments?.map(({ actor: recipient, description }) => (
          <div className="team-handoff" key={recipient}>
            {description} <span className="team-mention">@{actorName(recipient)}</span>
          </div>
        ))}
        {steps
          .filter((step) => !operations.length || step.handoff)
          .map((step) => (
            <div className="team-handoff" data-step-id={step.id} data-kind={step.kind} key={step.id}>
              {step.title}
            </div>
          ))}
      </div>
    </li>
  )
}

// Reconstruct only what was known at the selected instant in the recorded sample.
function atPosition(run: Run, position: number): Run {
  if (run.ended !== undefined && position >= run.ended) return run
  return {
    ...run,
    status: 'running',
    ended: undefined,
    steps: run.steps
      .filter((s) => s.at <= position)
      .map((s) =>
        (s.ended !== undefined ? s.ended > position : s.kind === 'image')
          ? {
              ...s,
              status: 'running',
              ended: undefined,
              detail: undefined,
              image: s.image && {
                id: s.image.id,
                name: s.image.name,
                layer: s.image.layer,
                columns: s.image.columns,
                rows: s.image.rows,
              },
            }
          : s,
      ),
  }
}

function timestamp(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

export function Timeline({
  runs,
  model,
  live,
  selected,
  initiallyOpen,
  onResize,
  recorded,
  onPlan,
  onSelectRecording,
  onPlayback,
}: Props) {
  const [variant, select] = useState(selected)
  const [open, setOpen] = useState<boolean>()
  const expanded = open ?? (live || !!initiallyOpen)
  const contentId = useId()
  const root = useRef<HTMLDivElement>(null)
  const source = runs.find((item) => item.variant === variant) ?? runs[0]
  const [position, seek] = useState<number>()
  const [paused, setPaused] = useState(false)
  const pause = useCallback(() => setPaused(true), [])
  const agent = source?.model ?? model
  const team = agent.startsWith('Codex CLI · 团队') || source?.steps.some((step) => step.actor)
  const playing = position !== undefined && !!recorded && !!source
  const run = playing ? atPosition(source, position) : source
  const playback = playing && team ? onPlayback : undefined
  const previous = useRef<Run>(undefined)
  useEffect(() => {
    if (team && !onPlayback) seek(undefined)
  }, [team, onPlayback])
  useEffect(() => {
    if (!playback) return
    // Pin the controls while dragging, even when rewinding to a single event.
    const frame = requestAnimationFrame(() => {
      if ((previous.current?.steps.length ?? 0) <= 1) root.current?.scrollIntoView({ block: 'start' })
    })
    return () => {
      cancelAnimationFrame(frame)
      previous.current = undefined
      playback(undefined)
    }
  }, [playback, source?.variant])
  useLayoutEffect(() => {
    if (!playback) return
    // Only the timer changes on most ticks. Keep the work pane (and its
    // preview iframe) stable until an event starts or finishes.
    const last = previous.current?.steps
    if (
      previous.current?.status === run.status &&
      last?.length === run.steps.length &&
      run.steps.every((s, i) => s.id === last[i].id && s.status === last[i].status)
    )
      return
    previous.current = run
    playback({ run, pause })
  }, [run, playback, pause])

  useEffect(() => {
    if (!playing || !source?.ended) {
      seek(undefined)
      return
    }
    if (paused) return
    let last = performance.now()
    const timer = window.setInterval(() => {
      const now = performance.now()
      const delta = (now - last) * 4
      last = now
      seek((current) =>
        current === undefined || current + delta >= source.ended! ? undefined : current + delta,
      )
    }, 80)
    return () => clearInterval(timer)
  }, [playing, paused, source?.started, source?.ended])
  useEffect(() => {
    if (playing) {
      const last = root.current?.querySelector('.timeline-body > ol > li:last-child')
      const tail =
        last?.querySelector('.team-handoff:last-child,ol:not([hidden]):last-child > li:last-child') ?? last
      tail?.scrollIntoView({ block: 'nearest' })
    }
  }, [playing, run?.steps.length])
  useEffect(() => {
    seek(undefined)
    select(selected)
  }, [selected])
  useEffect(() => {
    if (!root.current || !onResize) return
    const observer = new ResizeObserver(() => onResize())
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [live, onResize])

  if (!run) return null
  const isCodex = run.publicCodex || agent === 'Codex CLI' || agent === 'Codex CLI · 回放'
  const Status = states[run.status].icon
  const count = run.steps.filter(
    (step) => step.kind !== 'message' && (step.status === 'done' || step.status === 'failed'),
  ).length
  const overview = (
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
        {team && run.status !== 'running' ? (
          <span className="team-status" data-status={run.status}>
            <Status aria-label={states[run.status].label} />
          </span>
        ) : (
          !team && <Status aria-hidden="true" />
        )}
        {run.status === 'failed' && '执行失败 · '}
        {run.status === 'cancelled' && '已停止 · '}
        {team
          ? '协作记录' + (count ? ' · ' + count + ' 步' : '')
          : run.status === 'running' && !count
            ? '正在处理'
            : '已处理 ' + count + ' 步'}
        <ChevronDown aria-hidden="true" />
      </button>
      <Elapsed run={run} position={position} />
    </div>
  )
  return (
    <div className="timeline" ref={root} data-playing={playing} data-recorded={recorded} data-team={team}>
      <div className="timeline-agent">
        {team ? (
          overview
        ) : (
          <>
            <img src="./engineer.svg" alt="" />
            <b title={agent}>{isCodex ? 'Alex' : agent}</b>
            <span>工程师</span>
          </>
        )}
        {!team && isCodex && <small className="timeline-source">{agent}</small>}
        {recorded && source.ended && (
          <button
            className="timeline-replay"
            onClick={() => {
              if (!playing && team) onSelectRecording?.()
              setOpen(true)
              setPaused(false)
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
        {playing && team && source.ended && (
          <div className="timeline-scrub">
            <button
              aria-label={paused ? '继续回放' : '暂停回放'}
              onClick={() => {
                if (paused && position >= source.ended!) seek(source.started)
                setPaused(!paused)
              }}
            >
              {paused ? <Play /> : <Pause />}
            </button>
            <span>{timestamp(position - source.started)}</span>
            <input
              type="range"
              aria-label="回放进度"
              min={source.started}
              max={source.ended}
              step="any"
              value={position}
              aria-valuetext={duration(position - source.started)}
              onChange={(e) => {
                setPaused(true)
                seek(e.currentTarget.valueAsNumber)
              }}
            />
            <span>{timestamp(source.ended - source.started)}</span>
          </div>
        )}
      </div>
      <div className="timeline-body">
        {!team && overview}
        <ol className="timeline-steps" id={contentId} hidden={!expanded} key={run.variant}>
          {groupSteps(run.steps, team ? 'actor' : 'kind').map((steps) =>
            team ? (
              <TeamTurn
                key={steps[0].id}
                steps={steps}
                openPlan={onPlan ? () => onPlan(run) : undefined}
                pause={playing ? pause : undefined}
              />
            ) : (
              <StepGroup key={steps[0].id} steps={steps} />
            ),
          )}
        </ol>
        {team && run.status === 'running' && <TeamActivity run={run} />}
      </div>
    </div>
  )
}
