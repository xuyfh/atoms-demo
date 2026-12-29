import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import {
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleStop,
  Clock3,
  CodeXml,
  Ellipsis,
  Eye,
  FileCode2,
  FileText,
  FolderOpen,
  ListChecks,
  LoaderCircle,
  SquareTerminal,
} from 'lucide-react'
import { Menu } from './Menu'
import { Preview } from './Preview'
import { MemberFace } from './TeamFaces'
import { Artwork } from './Dialogs'
import { hasBoxPair } from './layers'
import {
  imageLayers,
  type AppFile,
  type Attempt,
  type Project,
  type Run,
  type Step,
  type Variant,
} from './model'
import { members } from './team'
import './build-workspace.css'

const Assets = lazy(() => import('./Panels').then((m) => ({ default: m.Assets })))
const WinterArt = lazy(async () => {
  const [{ default: sky }, { Assets }] = await Promise.all([
    import('./examples/winter-sky.avif?inline'),
    import('./Panels'),
  ])
  const file = { html: '<img src="' + sky + '" alt="冬夜雪村">' }
  return { default: ({ warn }: Pick<Props, 'warn'>) => <Assets file={file} warn={warn} /> }
})

const statuses = {
  waiting: { label: '待开始', icon: CircleDashed },
  running: { label: '进行中', icon: ChartNoAxesColumn },
  done: { label: '已完成', icon: CircleCheck },
  failed: { label: '未完成', icon: CircleAlert },
  cancelled: { label: '已停止', icon: CircleStop },
}

function TaskTime({ step, relative }: { step?: Step; relative: boolean }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (relative || step?.status !== 'running') return
    const timer = window.setInterval(() => tick(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [relative, step?.status])
  if (!step) return <>尚未开始</>
  if (step.status === 'running' && relative) return <>进行中</>
  if (step.status !== 'running' && step.ended === undefined) return <>耗时未知</>
  const seconds = Math.max(0, Math.floor(((step.ended ?? now) - step.at) / 1000))
  return (
    <>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </>
  )
}

// Older recordings have real assignments, but no separately captured plan.
function assignments(run: Run) {
  const plan = run.steps.find((s) => s.kind === 'plan')?.tasks
  const delegates = run.steps.filter((s) => s.kind === 'delegate' && s.actor && s.actor !== 'mike')
  const tasks =
    plan ??
    delegates.flatMap((step) =>
      step.actor ? [{ actor: step.actor, title: step.title, description: '' }] : [],
    )
  return tasks.map((task) => {
    const step = delegates.find((s) => s.actor === task.actor)
    const status: keyof typeof statuses = step?.status ?? (run.status === 'running' ? 'waiting' : run.status)
    return { ...task, step, status }
  })
}

export function TaskPlanner({ run }: { run: Run }) {
  const tasks = assignments(run)
  const { label, icon: State } = statuses[run.status]
  return (
    <section className="task-planner" aria-label="计划器">
      <div className="planner-summary" role="status">
        <span data-status={run.status}>
          <State />
          {label}
        </span>
        {tasks.length} 任务
      </div>
      {!tasks.length && <p>{run.status === 'running' ? '等待任务分派' : '本次没有任务记录'}</p>}
      {tasks.map(({ actor, title, description, status, step }) => {
        const { label, icon: Status } = statuses[status]
        const result = step?.detail && step.detail !== description ? step.detail : ''
        return (
          <details key={actor} className="planner-task" data-actor={actor} data-status={status}>
            <summary>
              <Status aria-label={label} />
              <span>
                {title}
                <span className="planner-meta">
                  <Clock3 />
                  <TaskTime step={step} relative={run.started === 0} />
                  <MemberFace actor={actor} />
                  {members[actor].name}
                  <span>{members[actor].role}</span>
                </span>
              </span>
              <ChevronDown />
            </summary>
            <div>
              {description && <p>{description}</p>}
              <p>
                {label}
                {result && ' · ' + result}
              </p>
            </div>
          </details>
        )
      })}
    </section>
  )
}

function Preparing({ run, openPlan }: { run: Run; openPlan: () => void }) {
  const last = run.steps.at(-1)
  const assigned = run.steps.some((s) => s.kind === 'plan' || s.kind === 'delegate')
  const actor = last?.actor
  const title =
    run.status === 'running' ? '正在准备预览' : '方案 ' + run.variant + ' ' + statuses[run.status].label
  return (
    <div className="build-preview">
      <div className="build-skeleton" aria-hidden="true">
        <div />
        <div>
          <i />
          <i />
          <i />
        </div>
        <div />
        <div>
          {Array.from({ length: 6 }, (_, i) => (
            <i key={i} />
          ))}
        </div>
      </div>
      <div className="build-notice">
        <div role="status">
          <strong>{title}</strong>
          {run.status !== 'running' ? (
            <span>其他方案结束后可查看结果。</span>
          ) : last ? (
            <span>
              {actor && (
                <>
                  <MemberFace actor={actor} />
                  {members[actor].name} ·{' '}
                </>
              )}
              {last.title}
            </span>
          ) : (
            <span>预览准备好后会自动显示。</span>
          )}
        </div>
        {assigned && (
          <button onClick={openPlan}>
            <ListChecks />
            计划器
          </button>
        )}
      </div>
    </div>
  )
}

export function designText(run?: Run) {
  return run?.steps.find((s) => s.kind === 'write' && s.title === '写入文件 DESIGN.md' && s.status === 'done')
    ?.detail
}

export function BuildFiles({
  design,
  file,
  previous = false,
  pause,
  children,
}: {
  design?: string
  file?: AppFile
  previous?: boolean
  pause?: () => void
  children?: ReactNode
}) {
  const [html, setHtml] = useState(!!children || (!!file && !design))
  const showHTML = file && (html || !design)
  return (
    <div className="build-files">
      <nav aria-label="项目文件">
        {design && (
          <button
            aria-pressed={!showHTML}
            onClick={() => {
              pause?.()
              setHtml(false)
            }}
          >
            <FileText />
            DESIGN.md
          </button>
        )}
        {file && (
          <button
            aria-pressed={!!showHTML}
            onClick={() => {
              pause?.()
              setHtml(true)
            }}
          >
            <FileCode2 />
            index.html
          </button>
        )}
      </nav>
      {showHTML && children ? (
        children
      ) : (
        <div className="build-file-readonly">
          <div className="build-file-header">
            {showHTML ? 'index.html' : 'DESIGN.md'}
            <span>{showHTML ? (previous ? '上一版' : '草稿') : '设计说明'} · 只读</span>
          </div>
          <pre tabIndex={0} key={showHTML ? 'html' : 'design'}>
            {showHTML ? file.html : design}
          </pre>
        </div>
      )}
    </div>
  )
}

function GeneratedArt({ steps, pause, relative }: { steps: Step[]; pause: () => void; relative: boolean }) {
  return (
    <section className="generated-art" aria-label="图片生成记录">
      <h2>
        生成素材 <span>{steps.length} 项</span>
      </h2>
      <div
        data-layered={steps.some((step) => step.image?.layer)}
        data-paired={hasBoxPair(steps.map((step) => step.image))}
      >
        {steps.map((step) => {
          const { label, icon: State } = statuses[step.status]
          const { image } = step
          return (
            <figure key={step.id} data-status={step.status} data-layer={image?.layer}>
              {image?.layer && (
                <div className="artwork-layer" title={image.name}>
                  {imageLayers[image.layer]}
                  {image.columns && image.rows && <span>透明图集 · {image.columns * image.rows} 格</span>}
                </div>
              )}
              {image?.src ? (
                <Artwork image={image} pause={pause} />
              ) : (
                <div className="artwork-pending" role="status">
                  {step.status === 'running' ? (
                    <>
                      <LoaderCircle />
                      正在生成图片
                    </>
                  ) : (
                    <>
                      <State />
                      {label}
                    </>
                  )}
                  {step.status !== 'running' && step.detail && <small>{step.detail}</small>}
                </div>
              )}
              <figcaption>
                {!image?.layer && <strong>{image?.name ?? step.title}</strong>}
                {image?.src && (
                  <span>
                    {image.width} × {image.height} · WebP
                  </span>
                )}
                <span className="artwork-time">
                  <Clock3 />
                  <TaskTime step={step} relative={relative} />
                </span>
              </figcaption>
            </figure>
          )
        })}
      </div>
    </section>
  )
}

export function Terminal({ run }: { run?: Run }) {
  const commands = run?.steps.filter((step) => step.kind === 'command') ?? []
  return (
    <div className="build-terminal" role="log" aria-label="终端">
      {!commands.length && <p>暂无命令记录</p>}
      {commands.map((step) => {
        const { label, icon: State } = statuses[step.status]
        return (
          <div key={step.id} data-status={step.status}>
            <div>
              <State />
              {step.title}
              <span>
                {label}
                {!(run?.started === 0 && step.status === 'running') && (
                  <>
                    {' '}
                    · <TaskTime step={step} relative={run?.started === 0} />
                  </>
                )}
              </span>
            </div>
            <pre>{step.detail}</pre>
          </div>
        )
      })}
    </div>
  )
}

export const runViews = [
  ['planner', '计划器', ListChecks],
  ['terminal', '终端', SquareTerminal],
] as const
export type RunView = (typeof runViews)[number][0]
type BuildView = 'preview' | 'code' | 'assets' | RunView

export function hasRunView(run: Run | undefined, view: RunView) {
  if (!run) return false
  return view === 'planner' ? assignments(run).length > 0 : run.steps.some((step) => step.kind === 'command')
}

interface Props {
  attempt: Attempt
  follow: boolean
  setFollow: (on: boolean) => void
  planRequest?: { variant: Variant }
  drafts: Partial<Record<Variant, AppFile>>
  previous?: AppFile
  project: Project
  pauseReplay?: () => void
  warn: (message: string) => void
}

export function BuildWorkspace(props: Props) {
  const { attempt, follow, setFollow, planRequest, drafts, previous, project, pauseReplay, warn } = props
  const [selected, select] = useState<Variant>('A')
  const [manual, choose] = useState<BuildView>('preview')
  useEffect(() => {
    if (planRequest) {
      select(planRequest.variant)
      choose('planner')
    }
  }, [planRequest])
  const run = attempt.runs.find((r) => r.variant === selected) ?? attempt.runs[0]
  if (!run) return null
  const draft = drafts[run.variant]
  const file = draft ?? previous
  const design = designText(run)
  const images = run.steps.filter((step) => step.kind === 'image')
  const artwork =
    images.length > 0 || (!draft && run.steps.some((step) => step.illustration === 'winter-sky.avif'))
  const latestTool = run.steps
    .filter((step) => step.kind === 'command' || step.kind === 'image' || step.illustration)
    .at(-1)
  const tasks = assignments(run)
  const planning =
    run.status === 'running' && tasks.length > 0 && !tasks.some((t) => t.actor === 'alex' && t.step)
  const live = draft
    ? 'preview'
    : latestTool?.kind === 'command'
      ? 'terminal'
      : artwork
        ? 'assets'
        : design
          ? 'code'
          : planning
            ? 'planner'
            : 'preview'
  const requested = follow ? live : manual
  const view =
    !file && ((requested === 'assets' && !artwork) || (requested === 'code' && !design))
      ? 'preview'
      : requested
  const heading = runViews.find(([id]) => id === view)?.[1]
  function open(next: BuildView) {
    choose(next)
    setFollow(false)
  }
  return (
    <section className="workspace build-workspace" data-view={view} data-following={follow}>
      <div className="toolbar">
        <div className="tabs">
          <button
            aria-label="预览"
            title="预览"
            aria-pressed={view === 'preview'}
            onClick={() => open('preview')}
          >
            <Eye />
            {view === 'preview' && <span>预览</span>}
          </button>
          <button
            disabled={!file && !design}
            aria-label="代码"
            aria-pressed={view === 'code'}
            title={file || design ? '代码' : '生成文件后可查看代码'}
            onClick={() => open('code')}
          >
            <CodeXml />
            {view === 'code' && <span>代码</span>}
          </button>
          <button
            disabled={!file && !artwork}
            aria-label="素材"
            aria-pressed={view === 'assets'}
            title={file || artwork ? '素材' : '生成网页后可查看素材'}
            onClick={() => open('assets')}
          >
            <FolderOpen />
            {view === 'assets' && <span>素材</span>}
          </button>
          <Menu
            label="更多工具"
            side={heading ? 'chosen' : ''}
            trigger={
              <>
                <Ellipsis />
                {heading && <span>更多</span>}
              </>
            }
          >
            {runViews.map(([id, label, Icon]) => (
              <button key={id} onClick={() => open(id)}>
                <Icon />
                {label}
                {view === id && <Check />}
              </button>
            ))}
          </Menu>
        </div>
        {heading && <strong className="build-heading">{heading}</strong>}
        <div className="build-controls">
          {attempt.runs.length > 1 && (
            <div className="build-variants" role="group" aria-label="切换构建方案">
              {attempt.runs.map((item) => (
                <button
                  key={item.variant}
                  aria-label={'构建方案 ' + item.variant}
                  aria-pressed={run === item}
                  onClick={() => select(item.variant)}
                >
                  {item.variant}
                </button>
              ))}
            </div>
          )}
          <button
            className="build-follow"
            role="switch"
            aria-checked={follow}
            title={follow ? '暂停跟随' : '恢复自动切换工作区'}
            onClick={() => (follow ? open(view) : setFollow(true))}
          >
            {follow ? '正在跟随智能体' : '跟随智能体'}
          </button>
        </div>
      </div>
      <div className="stage">
        <div className="sheet">
          {view === 'planner' && <TaskPlanner key={run.variant} run={run} />}
          {view === 'terminal' && <Terminal key={run.variant} run={run} />}
          {view === 'code' && (
            <BuildFiles
              key={run.variant}
              design={design}
              file={file}
              previous={!draft}
              pause={() => open('code')}
            />
          )}
          {view === 'assets' && images.length > 0 && (
            <GeneratedArt
              key={run.variant}
              steps={images}
              pause={pauseReplay ?? (() => open('assets'))}
              relative={run.started === 0}
            />
          )}
          {view === 'assets' && images.length === 0 && (
            <Suspense fallback={<div className="opening">正在打开…</div>}>
              <div className="studio-panel studio-assets">
                <div className="panel-body">
                  {artwork ? (
                    <WinterArt warn={warn} />
                  ) : (
                    file && <Assets key={file.id} file={file} project={project} warn={warn} />
                  )}
                </div>
              </div>
            </Suspense>
          )}
          {view === 'preview' &&
            (file ? (
              <>
                <Preview key={run.variant} file={file} warn={warn} transient />
                <div className="build-version" role="status">
                  {draft ? '临时预览，操作不会保存' : '上一版预览，正在构建新版本'}
                </div>
              </>
            ) : (
              <Preparing run={run} openPlan={() => open('planner')} />
            ))}
        </div>
      </div>
    </section>
  )
}
