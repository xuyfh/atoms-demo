import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AppWindow,
  ArrowUpRight,
  Bot,
  Check,
  Copy,
  Download,
  FileCode2,
  History,
  ImageOff,
  Images,
  LayoutGrid,
  Link2,
  List,
  NotebookPen,
  Pencil,
  Search,
  Send,
  SquareTerminal,
} from 'lucide-react'
import { ArtworkDialog, Dialog } from './Dialogs'
import { hasBoxPair, layerIndex } from './layers'
import { imageFormat } from './inline-image.mjs'
import { current as currentFile, type AppFile, type GeneratedImage, type Project } from './model'
import { Timeline } from './Timeline'
import './panels.css'

export type PanelView = 'overview' | 'assets' | 'code' | 'logs' | 'notes'
type Props = {
  view: PanelView
  project: Project
  file: AppFile
  showHistory: () => void
  share: () => void
  edit: (html: string, summary: string) => void
  warn: (msg: string) => void
  busy?: boolean
}
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
function size(html: string) {
  const bytes = new Blob([html]).size
  return bytes >= 1024 * 1024
    ? (bytes / (1024 * 1024)).toFixed(2) + ' MiB'
    : (bytes / 1024).toFixed(1) + ' KiB'
}

function Overview({ project, file, share, showHistory, busy }: Props) {
  const revision = project.versions[project.active]
  return (
    <>
      <div className="overview-project">
        <AppWindow />
        <div>
          <h2>{project.name}</h2>
          <p>{revision.summary}</p>
        </div>
      </div>
      <section className="overview-launch" aria-label="项目概览">
        <div className="overview-publish">
          <h2>{file.published ? '你的 app 已上线' : '发布你的 app'}</h2>
          <p>
            {file.published
              ? '复制当前版本的链接，让其他人打开并体验你的作品。'
              : '生成当前版本的分享链接，让其他人无需登录就能体验你的作品。'}
          </p>
          <button disabled={busy} onClick={share}>
            <Send />
            {file.published ? '分享应用' : '发布应用'}
          </button>
        </div>
        <div className="overview-fields">
          <button disabled={busy} onClick={showHistory} aria-label="查看历史版本">
            <span>
              <History />
              当前版本
              <ArrowUpRight />
            </span>
            <b>
              v{project.active + 1}
              {revision.files.length > 1 && ' · 方案 ' + file.opts.variant}
            </b>
          </button>
          <button disabled={busy} onClick={share}>
            <span>
              <Link2 />
              分享链接
              <ArrowUpRight />
            </span>
            <b>{file.published ? '查看链接' : '未发布'}</b>
          </button>
          <div>
            <span>
              <Bot />
              生成方式
            </span>
            <b>{file.model}</b>
          </div>
          <div>
            <span>
              <FileCode2 />
              网页大小
            </span>
            <b>{size(file.html)}</b>
          </div>
        </div>
      </section>
      <div className="panel-heading">
        <small>最近更新于 {time.format(project.updated)}</small>
        {file.issues && (
          <small>
            {file.issues.length ? '试运行提醒 · ' + file.issues.join('、') : '桌面和手机试运行通过'}
          </small>
        )}
      </div>
    </>
  )
}

function Code({ file, edit, warn, busy }: Props) {
  const [copied, setCopied] = useState(false)
  const [draft, setDraft] = useState<string>()
  const timer = useRef<number>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(file.html)
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      warn('无法访问剪贴板，请手动选择代码复制。')
    }
  }
  return (
    <div className="code panel-code">
      <div>
        <FileCode2 />
        index.html<small>{size(file.html)}</small>
        <button onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? '已复制' : '复制代码'}
        </button>
        <button disabled={busy} onClick={() => setDraft(file.html)}>
          <Pencil />
          编辑代码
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
      {draft !== undefined && (
        <Dialog className="panel-editor" title="编辑代码" onClose={() => setDraft(undefined)}>
          <textarea
            aria-label="HTML 源码"
            spellCheck={false}
            autoCapitalize="off"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="panel-heading">
            <small>保存后生成新版本</small>
            <button className="panel-action" onClick={() => setDraft(undefined)}>
              取消
            </button>
            <button
              className="panel-action blue"
              disabled={busy || !draft.trim() || draft === file.html}
              onClick={() => edit(draft, '手动编辑了 index.html。')}
            >
              保存版本
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

type Asset = { name: string; format: string; src: string }

// Parse source without a browsing context. Never mount project markup in the studio DOM.
async function readAssets(html: string) {
  const { parse, serializeOuter } = await import('parse5')
  const assets = new Map<string, Asset>()
  const nodes = parse(html).childNodes.slice().reverse()
  while (nodes.length) {
    const node = nodes.pop()!
    if (!('tagName' in node)) continue
    const attr = (name: string) => node.attrs.find((a) => a.name === name)?.value
    let src: string
    if (node.tagName === 'svg') {
      if (!attr('xmlns')) node.attrs.push({ name: 'xmlns', value: 'http://www.w3.org/2000/svg' })
      if (!attr('xlink')) node.attrs.push({ name: 'xmlns:xlink', value: 'http://www.w3.org/1999/xlink' })
      src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serializeOuter(node))
    } else if (node.tagName === 'img') {
      src = attr('src')?.trim() || ''
    } else {
      for (let i = node.childNodes.length - 1; i >= 0; i--) nodes.push(node.childNodes[i])
      continue
    }
    const match = /^data:image\/(png|jpe?g|webp|gif|avif|svg\+xml)[;,]/i.exec(src)
    if (!match || assets.has(src)) continue
    const format = match[1].split('+')[0].toUpperCase()
    const parent = node.parentNode
    const caption =
      parent && 'attrs' in parent
        ? parent.attrs.find((a) => a.name === 'aria-label' || a.name === 'title')?.value
        : undefined
    const name =
      attr('alt') ||
      attr('aria-label') ||
      attr('title') ||
      caption ||
      attr('id') ||
      '图片 ' + (assets.size + 1)
    assets.set(src, { src, name, format })
  }
  return [...assets.values()]
}

// SVG is displayed only in image mode. Export pixels so downloaded files cannot run scripts.
async function downloadImage({ src, name }: Asset, generated?: GeneratedImage) {
  const link = document.createElement('a')
  link.download = (generated?.name ?? name).replace(/[\\/:*?"<>|]/g, '-').slice(0, 80) + '.png'
  if (generated && imageFormat(src) === 'png') {
    // A generated PNG already is the full-resolution export. Drawing it to
    // canvas would alter the encoded bytes and could downsample large scenes.
    link.href = src
    link.click()
    return
  }
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight))
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error()
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve))
  if (!png) throw Error()
  link.href = URL.createObjectURL(png)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function AssetCard({
  asset,
  generated,
  selected,
  select,
  download,
}: {
  asset: Asset
  generated?: GeneratedImage
  selected: boolean
  select: () => void
  download: () => void
}) {
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const name = generated?.name ?? asset.name
  const title = '下载 ' + name + ' 为 PNG'
  return (
    <article className="asset-card" data-layer={generated?.layer}>
      <button
        className="asset-select"
        aria-label={'选择 ' + name}
        aria-pressed={selected}
        onClick={select}
        disabled={failed}
      >
        <span className="asset-preview" data-sheet={!!generated?.columns}>
          {failed ? (
            <ImageOff aria-label="无法预览" />
          ) : (
            <img
              src={asset.src}
              alt={asset.name}
              draggable={false}
              loading="lazy"
              onError={() => setFailed(true)}
            />
          )}
        </span>
        <span className="asset-caption">
          <b title={asset.name}>{name}</b>
          <small>{asset.format}</small>
        </span>
        {selected && <Check className="asset-check" />}
      </button>
      {generated && !failed && (
        <button
          className="asset-inspect"
          aria-haspopup="dialog"
          aria-label={'查看大图 · ' + generated.name}
          onClick={() => setOpen(true)}
        >
          {generated.columns ? '查看分格' : '查看大图'}
        </button>
      )}
      {open && generated && <ArtworkDialog image={generated} onClose={() => setOpen(false)} />}
      <button className="icon" aria-label={title} title={title} disabled={failed} onClick={download}>
        <Download />
      </button>
    </article>
  )
}

export function Assets({
  file,
  warn,
  project,
}: {
  file: Pick<AppFile, 'html'>
  warn: Props['warn']
  project?: Project
}) {
  // A draft may reuse assets from the selected file before its own revision exists.
  const layers = useMemo(() => {
    const source = project && currentFile(project)
    return project && source ? layerIndex(project, source.id) : new Map<string, GeneratedImage>()
  }, [project])
  const [assets, setAssets] = useState<Asset[]>()
  const [error, setError] = useState(false)
  const [query, setQuery] = useState('')
  const [layout, setLayout] = useState<'grid' | 'list'>('grid')
  const [selected, select] = useState<Asset>()
  const [format, filter] = useState('')
  useEffect(() => {
    let active = true
    readAssets(file.html).then(
      (items) => active && setAssets(items),
      () => active && setError(true),
    )
    return () => {
      active = false
    }
  }, [file.html])
  const formats = [...new Set(assets?.map((item) => item.format))]
  const visible = assets?.filter(
    (item) =>
      (!format || item.format === format) &&
      [item.name, layers.get(item.src)?.name, item.format]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const current = selected && visible?.includes(selected) ? selected : undefined
  const download = (asset: Asset) =>
    downloadImage(asset, layers.get(asset.src)).catch(() => warn('这张图片无法导出。'))
  return (
    <>
      <div className="asset-toolbar">
        <div role="group" aria-label="素材布局">
          <button
            aria-label="网格视图"
            title="网格视图"
            aria-pressed={layout === 'grid'}
            onClick={() => setLayout('grid')}
          >
            <LayoutGrid />
          </button>
          <button
            aria-label="列表视图"
            title="列表视图"
            aria-pressed={layout === 'list'}
            onClick={() => setLayout('list')}
          >
            <List />
          </button>
        </div>
        <label className="asset-search">
          <Search />
          <input
            type="search"
            aria-label="搜索素材"
            placeholder="搜索素材"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          className="panel-action"
          title={current ? '下载为 PNG' : '先选择一张图片'}
          disabled={!current}
          onClick={() => current && download(current)}
        >
          <Download />
          下载
        </button>
      </div>
      <div className="asset-filters">
        <button
          aria-pressed={!format}
          onClick={() => {
            filter('')
            setQuery('')
          }}
        >
          全部
        </button>
        <select aria-label="图片格式" value={format} onChange={(e) => filter(e.target.value)}>
          <option value="">图片</option>
          {formats.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        {visible && <small>{visible.length} 项</small>}
      </div>
      {visible?.length ? (
        <div
          className={'asset-' + layout}
          data-paired={layout === 'grid' && hasBoxPair(visible.map((asset) => layers.get(asset.src)))}
        >
          {visible.map((asset) => (
            <AssetCard
              key={asset.src}
              asset={asset}
              generated={layers.get(asset.src)}
              selected={asset === current}
              select={() => select(asset === current ? undefined : asset)}
              download={() => download(asset)}
            />
          ))}
        </div>
      ) : (
        <div className="panel-placeholder">
          <Images />
          {error
            ? '读取素材失败，请刷新重试'
            : !assets
              ? '正在读取素材…'
              : assets.length
                ? '未找到匹配的素材'
                : '当前版本没有内嵌图片'}
        </div>
      )}
    </>
  )
}

function Logs({ project }: Props) {
  const [selected, select] = useState(project.active)
  const revision = project.versions[selected]
  const file = revision.files[revision.chosen]
  return (
    <>
      <div className="panel-heading">
        <h2>执行记录</h2>
        <select aria-label="选择记录版本" value={selected} onChange={(e) => select(Number(e.target.value))}>
          {project.versions
            .map((v, i) => (
              <option key={v.id} value={i}>
                v{i + 1} · {time.format(v.time)}
              </option>
            ))
            .reverse()}
        </select>
      </div>
      {revision.runs?.length ? (
        <article className="panel-card">
          <small>
            {revision.recorded ? '示例回放 · ' : ''}
            {file.title}
          </small>
          <Timeline
            key={revision.id}
            runs={revision.runs}
            model={file.model}
            selected={file.opts.variant}
            live={false}
            initiallyOpen
            recorded={revision.recorded}
          />
        </article>
      ) : (
        <div className="panel-placeholder">
          <SquareTerminal />
          这个版本没有执行记录
        </div>
      )}
    </>
  )
}

function Notes({ project }: Props) {
  const key = 'forma:notes:' + project.id
  const [note, setNote] = useState(() => {
    try {
      return localStorage.getItem(key) ?? ''
    } catch {
      return null
    }
  })
  const [error, setError] = useState(note === null)
  function change(value: string) {
    setNote(value)
    try {
      if (value) localStorage.setItem(key, value)
      else localStorage.removeItem(key)
      setError(false)
    } catch {
      setError(true)
    }
  }
  return (
    <>
      <div className="panel-heading">
        <h2>
          <NotebookPen />
          笔记本
        </h2>
        <small role="status">{error ? '无法保存，请及时复制笔记' : '自动保存到本机'}</small>
      </div>
      <textarea
        className="panel-note"
        aria-label="项目笔记"
        value={note ?? ''}
        placeholder="写下项目灵感、待办或改版计划…"
        onChange={(e) => change(e.target.value)}
      />
      <small>笔记仅在本机可见，分享作品时不会带上笔记。</small>
    </>
  )
}

export function Panels(props: Props) {
  if (props.view === 'code') return <Code key={props.file.id} {...props} />
  const Content = { overview: Overview, assets: Assets, logs: Logs, notes: Notes }[props.view]
  return (
    <div
      className={'studio-panel studio-' + props.view}
      key={props.view === 'notes' ? props.project.id : props.file.id}
    >
      <div className="panel-body">
        <Content {...props} />
      </div>
    </div>
  )
}
