import { lazy, Suspense, useState } from 'react'
import {
  Check,
  CodeXml,
  Columns2,
  Eye,
  Maximize,
  Minimize,
  Monitor,
  RotateCw,
  Smartphone,
  LayoutGrid,
  FolderOpen,
  Ellipsis,
  NotebookPen,
  House,
  ChevronDown,
  SquareArrowOutUpRight,
  MousePointerSquareDashed,
  Type,
  Palette,
  PanelBottom,
  Pin,
  PinOff,
  ChevronsRight,
  List,
} from 'lucide-react'
import { Preview } from './Preview'
import {
  BuildFiles,
  TaskPlanner,
  Terminal,
  designText,
  hasRunView,
  runViews,
  type RunView,
} from './BuildWorkspace'
import { Menu } from './Menu'
import type { Project, AppFile, Run } from './model'
import type { PanelView } from './Panels'
import type { DesignMode, DesignTarget } from './design'
import { showPreview } from './publish'
import './tool-pins.css'

const Panels = lazy(() => import('./Panels').then((m) => ({ default: m.Panels })))
export type View = 'preview' | 'compare' | PanelView | RunView
type Props = {
  project: Project
  plannerRun?: Run
  view: View
  setView: (v: View) => void
  choose: (i: number) => void
  warn: (msg: string) => void
  fullscreen: boolean
  expand: () => void
  busy: boolean
  collapsed: boolean
  restore: () => void
  design: DesignMode
  switchDesign: (next: DesignMode) => void
  select: (t: DesignTarget) => void
  edit: (html: string, summary: string) => void
  temp: string | null
  updateInfo: (name: string, description: string) => void
  showHistory: () => void
  share: () => void
}
const tabs = [
  ['preview', '预览', Eye],
  ['overview', '概览', LayoutGrid],
  ['code', '代码', CodeXml],
  ['assets', '素材', FolderOpen],
  ['compare', '对比', Columns2],
] as const
const extraTabs = [...runViews, ['logs', '执行记录', List], ['notes', '笔记本', NotebookPen]] as const
type ExtraTab = (typeof extraTabs)[number][0]
const pinKey = 'forma:tool-pins'

function readPins(): ExtraTab[] {
  try {
    const saved = JSON.parse(localStorage.getItem(pinKey) ?? '[]')
    return extraTabs.map(([id]) => id).filter((id) => Array.isArray(saved) && saved.includes(id))
  } catch {
    return []
  }
}

const tools = [
  ['select', '选择元素', MousePointerSquareDashed],
  ['text', '修改文本', Type],
  ['theme', '主题', Palette],
] as const
function DesignBar({ design, switchDesign }: Pick<Props, 'design' | 'switchDesign'>) {
  const focused = design === 'select' || design === 'text'
  return (
    <div className="design-bar" role="group" aria-label="可视化编辑">
      {tools.map(([mode, label, Icon]) =>
        focused && design !== mode ? null : (
          <button
            key={mode}
            aria-label={label}
            aria-pressed={design === mode}
            title={label}
            onClick={() => switchDesign(design === mode ? null : mode)}
          >
            <Icon />
          </button>
        ),
      )}
      {focused && (
        <>
          <span>{design === 'text' ? '点击文本内容进行修改' : '点击元素添加到对话'}</span>
          <button className="exit" onClick={() => switchDesign(null)}>
            退出
          </button>
        </>
      )}
    </div>
  )
}

async function openTab(file: AppFile, warn: Props['warn']) {
  const tab = window.open('about:blank', '_blank')
  if (!tab) return warn('浏览器阻止了新标签页，请允许弹窗后重试。')
  tab.opener = null
  try {
    await showPreview(tab, file.html, file.backend)
  } catch (err) {
    tab.close()
    warn(err instanceof Error ? err.message : '打开预览失败')
  }
}

export function Workspace({
  project,
  plannerRun,
  view,
  setView,
  choose,
  warn,
  fullscreen,
  expand,
  busy,
  design,
  switchDesign,
  select,
  edit,
  temp,
  showHistory,
  updateInfo,
  share,
  collapsed,
  restore,
}: Props) {
  const [mobile, setMobile] = useState(false)
  const [bar, showBar] = useState(true)
  const [reload, load] = useState(0)
  const [sections, setSections] = useState<string[]>([])
  const [jump, navigate] = useState<{ index: number }>()
  const rev = project.versions[project.active]
  const file = rev.files[rev.chosen]
  const run = rev.runs?.find((item) => item.variant === file.opts.variant)
  const comparing = view === 'compare' && rev.files.length > 1
  const viewport = view === 'preview'
  const phone = mobile ? '桌面预览' : '手机预览'
  const [pins, setPins] = useState(readPins)
  const available = extraTabs.filter(
    ([id]) => id === view || id === 'logs' || id === 'notes' || hasRunView(run, id),
  )
  const visibleTabs = [...tabs, ...available.filter(([id]) => id === view || pins.includes(id))]
  function togglePin(id: ExtraTab) {
    const next = pins.includes(id) ? pins.filter((pin) => pin !== id) : [...pins, id]
    setPins(next)
    try {
      localStorage.setItem(pinKey, JSON.stringify(next))
    } catch {
      warn('无法保存工具栏偏好，固定设置仅在当前页面生效。')
    }
  }
  function refresh() {
    load((n) => n + 1)
    navigate(undefined)
  }
  const frame = (f: AppFile) => (
    <Preview
      key={f.id + reload}
      file={viewport && temp !== null ? { ...f, html: temp } : f}
      transient={temp !== null}
      warn={warn}
      design={viewport ? design : null}
      onSections={viewport ? setSections : undefined}
      jump={jump}
      onSelect={viewport ? select : undefined}
      onEdit={viewport ? edit : undefined}
    />
  )
  function panel(view: PanelView | RunView) {
    if (view === 'planner') {
      const selected = plannerRun ?? run
      return selected ? (
        <TaskPlanner key={selected.started + selected.variant} run={selected} />
      ) : (
        <div className="opening">当前版本没有任务记录</div>
      )
    }
    if (view === 'terminal') return <Terminal run={run} />
    const content = (
      <Suspense fallback={<div className="opening">正在打开…</div>}>
        <Panels
          attachAsset={select}
          {...{ view, project, file, showHistory, share, edit, warn, busy, updateInfo }}
        />
      </Suspense>
    )
    const text = view === 'code' ? designText(run) : undefined
    return text ? (
      <BuildFiles key={file.id} design={text} file={file}>
        {content}
      </BuildFiles>
    ) : (
      content
    )
  }
  return (
    <section className={'workspace ' + (fullscreen ? 'fullscreen' : '')}>
      <div className="toolbar workspace-tools">
        {collapsed && (
          <button className="icon restore-chat" aria-label="展开对话" title="展开对话" onClick={restore}>
            <ChevronsRight />
          </button>
        )}
        <div className="tabs">
          {visibleTabs.map(([tab, label, Icon]) =>
            tab === 'compare' && rev.files.length < 2 ? null : (
              <button
                key={tab}
                className={available.some(([id]) => id === tab) ? 'extra-tab' : undefined}
                aria-label={label}
                title={label}
                aria-pressed={view === tab}
                onClick={() => setView(tab)}
              >
                <Icon />
                {view === tab && <span>{label}</span>}
              </button>
            ),
          )}
          <Menu label="更多工具" side="tool-menu" trigger={<Ellipsis />}>
            {available.map(([id, label, Icon]) => {
              const pinned = pins.includes(id)
              const action = (pinned ? '取消固定' : '固定') + label
              return (
                <div className="tool-row" key={id}>
                  <button onClick={() => setView(id)}>
                    <Icon />
                    {label}
                    {view === id && <Check />}
                  </button>
                  <button
                    className="pin-tool"
                    aria-label={action}
                    title={action}
                    aria-pressed={pinned}
                    onClick={(event) => {
                      event.stopPropagation()
                      togglePin(id)
                    }}
                  >
                    {pinned ? <PinOff /> : <Pin />}
                  </button>
                </div>
              )
            })}
            {viewport && (
              <button
                onClick={() => {
                  switchDesign(null)
                  showBar(!bar)
                }}
              >
                <PanelBottom />
                {bar ? '隐藏编辑工具' : '显示编辑工具'}
              </button>
            )}
            <button onClick={expand}>
              {fullscreen ? <Minimize /> : <Maximize />}
              {fullscreen ? '退出全屏' : '全屏'}
            </button>
          </Menu>
        </div>
        <div className="tools">
          {viewport && (
            <>
              <button
                className="icon device"
                aria-label={phone}
                title={phone}
                onClick={() => setMobile(!mobile)}
              >
                {mobile ? <Smartphone /> : <Monitor />}
              </button>
              <Menu
                side="sections"
                label="页面导航"
                trigger={
                  <>
                    <House />
                    <span>{sections[(jump?.index ?? 0) - 1] || '首页'}</span>
                    <ChevronDown />
                  </>
                }
              >
                {['首页', ...sections].map((s, i) => (
                  <button key={i} onClick={() => navigate({ index: i })}>
                    {s}
                    {(jump?.index ?? 0) === i && <Check />}
                  </button>
                ))}
              </Menu>
              <button
                className="icon external"
                title="在新标签页中打开"
                aria-label="在新标签页中打开"
                onClick={() => openTab(temp !== null ? { ...file, html: temp } : file, warn)}
              >
                <SquareArrowOutUpRight />
              </button>
            </>
          )}
          {(viewport || comparing) && (
            <button className="icon" title="重新加载预览" aria-label="刷新预览" onClick={refresh}>
              <RotateCw />
            </button>
          )}
          <button
            className="icon expand"
            onClick={expand}
            title={fullscreen ? '退出全屏 (Esc)' : '全屏'}
            aria-label={fullscreen ? '退出全屏' : '全屏'}
          >
            {fullscreen ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      <div className={'stage ' + (comparing ? 'comparing' : '')}>
        {comparing ? (
          rev.files.map((f, i) => (
            <div key={f.id} className={'sheet ' + (i === rev.chosen ? 'winner' : '')}>
              <div className="compare-top">
                <b>方案 {f.opts.variant}</b>
                <small>{f.model}</small>
                <button disabled={busy} onClick={() => choose(i)}>
                  {i === rev.chosen ? (
                    <>
                      <Check />
                      当前方案
                    </>
                  ) : (
                    '采用此方案'
                  )}
                </button>
              </div>
              {frame(f)}
            </div>
          ))
        ) : (
          <div className={'sheet ' + (viewport && mobile ? 'phone' : '')}>
            {view === 'preview' || view === 'compare' ? (
              <>
                {frame(file)}
                {!busy && bar && <DesignBar design={design} switchDesign={switchDesign} />}
              </>
            ) : (
              panel(view)
            )}
          </div>
        )}
      </div>
    </section>
  )
}
