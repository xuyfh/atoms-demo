import { useState, type ReactNode } from 'react'
import {
  Check,
  Code2,
  Columns2,
  Copy,
  Eye,
  FileCode2,
  Maximize,
  Minimize,
  Monitor,
  RotateCw,
  Smartphone,
  Map,
  Timer,
  ListChecks,
  Wallet,
  PanelsTopLeft,
  ArrowUpRight,
} from 'lucide-react'
import { Preview } from './Preview'
import { type AppFile, type Kind, type Revision, ideas, labels, kinds } from './model'
export type View = 'preview' | 'code' | 'compare'
type Props = {
  rev?: Revision
  view: View
  setView: (v: View) => void
  choose: (i: number) => void
  warn: (msg: string) => void
  fullscreen: boolean
  expand: () => void
  example: (s: string) => void
  busy: boolean
}
const icons: Record<Kind, ReactNode> = {
  travel: <Map />,
  budget: <Wallet />,
  focus: <Timer />,
  tracker: <ListChecks />,
  board: <PanelsTopLeft />,
}
export function Gallery({ example, busy }: Pick<Props, 'example' | 'busy'>) {
  return (
    <div className="gallery">
      <img src="./mark.svg" alt="" />
      <h1>想做一个什么应用？</h1>
      <p>输入你的想法，或者从一个示例开始。</p>
      <div className="starter-grid">
        {kinds.map((k) => (
          <button key={k} disabled={busy} onClick={() => example(ideas[k])}>
            <i className={k}>{icons[k]}</i>
            <b>{labels[k]}</b>
            <ArrowUpRight />
          </button>
        ))}
      </div>
    </div>
  )
}
function Code({ file, warn }: { file: AppFile; warn: Props['warn'] }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(file.html)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      warn('无法访问剪贴板，请手动选择代码复制。')
    }
  }
  return (
    <div className="code">
      <div>
        <FileCode2 />
        index.html<small>{(new Blob([file.html]).size / 1024).toFixed(1)} KB</small>
        <button onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? '已复制' : '复制代码'}
        </button>
      </div>
      <pre tabIndex={0}>
        {file.html.split('\n').map((line, i) => (
          <span key={i}>
            <i>{i + 1}</i>
            <code>{line || ' '}</code>
          </span>
        ))}
      </pre>
    </div>
  )
}
export function Workspace({ rev, view, setView, choose, warn, fullscreen, expand, example, busy }: Props) {
  const [mobile, setMobile] = useState(false)
  const [reload, load] = useState(0)
  const tabs = [
    ['preview', '预览', <Eye />],
    ['code', '代码', <Code2 />],
    ['compare', '对比', <Columns2 />],
  ] as const
  if (!rev)
    return (
      <section className="workspace empty">
        <Gallery example={example} busy={busy} />
      </section>
    )
  const file = rev.files[rev.chosen]
  const comparing = view === 'compare' && rev.files.length > 1
  const frame = (f: AppFile) => <Preview file={f} warn={warn} key={f.id + reload} />
  return (
    <section className={'workspace ' + (fullscreen ? 'fullscreen' : '')}>
      <div className="toolbar">
        <div className="tabs">
          {tabs.map(([tab, label, icon]) =>
            tab === 'compare' && rev.files.length < 2 ? null : (
              <button key={tab} onClick={() => setView(tab)} aria-pressed={tab === view}>
                {icon}
                {label}
              </button>
            ),
          )}
        </div>
        {view === 'preview' && (
          <div className="devices">
            <button
              className="icon"
              onClick={() => setMobile(false)}
              aria-pressed={!mobile}
              aria-label="桌面预览"
              title="桌面预览"
            >
              <Monitor />
            </button>
            <button
              className="icon"
              onClick={() => setMobile(true)}
              aria-pressed={mobile}
              aria-label="手机预览"
              title="手机预览"
            >
              <Smartphone />
            </button>
          </div>
        )}
        <div className="tools">
          {view !== 'code' && (
            <button
              className="icon"
              onClick={() => load((n) => n + 1)}
              title="刷新预览"
              aria-label="刷新预览"
            >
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
                  {rev.chosen === i ? (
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
          <div className={'sheet ' + (view === 'preview' && mobile ? 'phone' : '')}>
            {view === 'code' ? <Code file={file} warn={warn} /> : frame(file)}
          </div>
        )}
      </div>
    </section>
  )
}
