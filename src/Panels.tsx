import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AppWindow,
  ArrowLeft,
  ArrowUpRight,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  History,
  ImageOff,
  Images,
  LayoutGrid,
  Link2,
  List,
  Minus,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Send,
  SquareTerminal,
} from 'lucide-react'
import { ArtworkDialog, Dialog } from './Dialogs'
import { hasBoxPair, layerIndex } from './layers'
import { current as currentFile, type AppFile, type GeneratedImage, type Project } from './model'
import { Timeline } from './Timeline'
import type { DesignTarget } from './design'
import './panels.css'
import './app-info.css'

export type PanelView = 'overview' | 'assets' | 'code' | 'logs' | 'notes'
type Props = {
  view: PanelView
  project: Project
  file: AppFile
  attachAsset: (target: DesignTarget) => void
  updateInfo: (name: string, description: string) => void
  showHistory: () => void
  share: () => void
  edit: (html: string, summary: string) => void
  warn: (msg: string) => void
  busy?: boolean
}
const time = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
function size(html: string) {
  return byteSize(new Blob([html]).size)
}
function byteSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? (bytes / (1024 * 1024)).toFixed(2) + ' MiB'
    : (bytes / 1024).toFixed(1) + ' KiB'
}

function ApplicationInfo({
  project,
  close,
  updateInfo,
}: Pick<Props, 'project' | 'updateInfo'> & { close: () => void }) {
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState(project.description ?? '')
  return (
    <Dialog title="编辑应用信息" className="app-info" onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!name.trim()) return
          updateInfo(name.trim(), description.trim())
          close()
        }}
      >
        <label>
          应用名称
          <input
            required
            maxLength={48}
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          应用简介
          <textarea
            rows={4}
            value={description}
            placeholder="留空时显示当前版本的说明"
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <p className="muted">仅更新本机项目资料。作品内容和已发布的链接保持不变。</p>
        <div>
          <button type="button" className="panel-action" onClick={close}>
            取消
          </button>
          <button type="submit" className="panel-action blue" disabled={!name.trim()}>
            保存信息
          </button>
        </div>
      </form>
    </Dialog>
  )
}
function Overview({ project, file, share, showHistory, busy, updateInfo }: Props) {
  const [editing, setEditing] = useState(false)
  const revision = project.versions[project.active]
  return (
    <>
      <div className="overview-project">
        <AppWindow />
        <div>
          <div className="overview-name">
            <h2>{project.name}</h2>
            <button
              className="icon"
              title="编辑应用信息"
              aria-label="编辑应用信息"
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              <Pencil />
            </button>
          </div>
          <p>{project.description || revision.summary}</p>
          {editing && (
            <ApplicationInfo project={project} close={() => setEditing(false)} updateInfo={updateInfo} />
          )}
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

type Asset = { name: string; format: string; src: string; selector: string }

// Parse source without a browsing context. Never mount project markup in the studio DOM.
async function readAssets(html: string) {
  const { parse, serializeOuter } = await import('parse5')
  const assets = new Map<string, Asset>()
  const ids = new Set<string>()
  const nodes = parse(html)
    .childNodes.map((node) => ({ node, parentPath: '', index: 1 }))
    .reverse()
  while (nodes.length) {
    const { node, parentPath, index } = nodes.pop()!
    if (!('tagName' in node)) continue
    const attr = (name: string) => node.attrs.find((a) => a.name === name)?.value
    // Refer to a source element in chat, never to the inline image payload.
    const id = attr('id')
    const selector =
      id && id.length <= 80 && !ids.has(id) && !/^data:/i.test(id)
        ? '#' + CSS.escape(id)
        : node.tagName === 'body' || !parentPath
          ? node.tagName
          : parentPath + ' > ' + CSS.escape(node.tagName) + ':nth-child(' + index + ')'
    if (id) ids.add(id)
    let src: string
    if (node.tagName === 'svg') {
      if (!attr('xmlns')) node.attrs.push({ name: 'xmlns', value: 'http://www.w3.org/2000/svg' })
      if (!attr('xlink')) node.attrs.push({ name: 'xmlns:xlink', value: 'http://www.w3.org/1999/xlink' })
      src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serializeOuter(node))
    } else if (node.tagName === 'img') {
      src = attr('src')?.trim() || ''
    } else {
      const children = node.childNodes.filter((child) => 'tagName' in child)
      for (let i = children.length - 1; i >= 0; i--) {
        nodes.push({ node: children[i], parentPath: selector, index: i + 1 })
      }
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
    assets.set(src, { src, name, format, selector })
  }
  return [...assets.values()]
}

function filename(asset: Asset, generated?: GeneratedImage, format = asset.format) {
  const stem = (generated?.name ?? asset.name)
    .replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '-')
    .replace(/\.(png|jpe?g|webp|gif|avif|svg)$/i, '')
    .trim()
    .slice(0, 80)
  return (stem || '图片') + '.' + format.toLowerCase()
}

function saveBlob(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

// readAssets accepts only inline image URLs. Keep raster originals byte-for-byte.
// SVGs are always rasterized so a downloaded file cannot run project scripts.
async function exportAsset(asset: Asset, generated?: GeneratedImage, asPng = false) {
  const { src, format } = asset
  const original = format === 'PNG' || (!asPng && format !== 'SVG')
  const name = filename(asset, generated, original ? format : 'PNG')
  if (original) return { name, blob: await (await fetch(src)).blob() }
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
  return { name, blob: png }
}

// PNG and WebP are already compressed. ZIP's store mode keeps the payloads
// intact and uses only one image's worth of temporary memory for each CRC.
async function archiveAssets(assets: Asset[], layers: Map<string, GeneratedImage>) {
  if (assets.length >= 0xffff) throw Error()
  const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
    return value
  })
  const entries: BlobPart[] = []
  const directory: BlobPart[] = []
  const encoder = new TextEncoder()
  let offset = 0
  let directorySize = 0
  for (const [index, asset] of assets.entries()) {
    const { name, blob } = await exportAsset(asset, layers.get(asset.src))
    const path = encoder.encode(String(index + 1).padStart(2, '0') + '-' + name)
    let crc = 0xffffffff
    for (const byte of new Uint8Array(await blob.arrayBuffer())) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]
    }
    const header = new DataView(new ArrayBuffer(30))
    header.setUint32(0, 0x04034b50, true)
    header.setUint16(4, 20, true)
    header.setUint16(6, 0x0800, true) // UTF-8
    header.setUint16(12, 33, true) // 1980-01-01, earliest DOS date
    header.setUint32(14, ~crc, true)
    header.setUint32(18, blob.size, true)
    header.setUint32(22, blob.size, true)
    header.setUint16(26, path.length, true)
    entries.push(header, path, blob)
    const record = new DataView(new ArrayBuffer(46))
    record.setUint32(0, 0x02014b50, true)
    record.setUint16(4, 20, true)
    new Uint8Array(record.buffer).set(new Uint8Array(header.buffer, 4), 6)
    record.setUint32(42, offset, true)
    directory.push(record, path)
    offset += header.byteLength + path.length + blob.size
    directorySize += record.byteLength + path.length
    if (offset + directorySize >= 0xffffffff) throw Error()
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, assets.length, true)
  end.setUint16(10, assets.length, true)
  end.setUint32(12, directorySize, true)
  end.setUint32(16, offset, true)
  return new Blob([...entries, ...directory, end], { type: 'application/zip' })
}

function AssetViewer({
  asset,
  generated,
  index,
  count,
  move,
  close,
  download,
  attach,
}: {
  asset: Asset
  generated?: GeneratedImage
  index: number
  count: number
  move: (delta: number) => void
  close: () => void
  download: () => void
  attach?: () => void
}) {
  const [zoom, setZoom] = useState(100)
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>()
  const [bytes, setBytes] = useState<number>()
  const [failed, setFailed] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const name = filename(asset, generated)
  useEffect(() => {
    const controller = new AbortController()
    fetch(asset.src, { signal: controller.signal })
      .then((response) => response.blob())
      .then((blob) => setBytes(blob.size))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    viewport.current?.focus()
    return () => controller.abort()
  }, [asset.src])
  useLayoutEffect(() => {
    const box = viewport.current!
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2
    box.scrollTop = (box.scrollHeight - box.clientHeight) / 2
  }, [zoom, dimensions])
  const shrink = () => setZoom((value) => Math.max(25, value - 25))
  const grow = () => setZoom((value) => Math.min(500, value + 25))
  const reset = () => setZoom(100)
  const shortcuts: Record<string, () => void> = {
    Escape: close,
    ArrowLeft: () => move(-1),
    ArrowRight: () => move(1),
    '-': shrink,
    '+': grow,
    '=': grow,
    '0': reset,
  }
  return (
    <section
      className="asset-viewer"
      aria-label="素材详情"
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || !Object.hasOwn(shortcuts, event.key)) return
        event.preventDefault()
        event.stopPropagation()
        shortcuts[event.key]()
      }}
    >
      <header>
        <button className="panel-action" title="返回素材列表 (Esc)" onClick={close}>
          <ArrowLeft />
          返回
        </button>
        <div role="group" aria-label="切换素材">
          <button
            className="icon"
            aria-label="上一个"
            title="上一个 (←)"
            disabled={count < 2}
            onClick={() => move(-1)}
          >
            <ChevronLeft />
          </button>
          <span aria-live="polite">
            {index + 1} / {count}
          </span>
          <button
            className="icon"
            aria-label="下一个"
            title="下一个 (→)"
            disabled={count < 2}
            onClick={() => move(1)}
          >
            <ChevronRight />
          </button>
        </div>
        <button
          className="panel-action"
          aria-label="下载当前素材"
          title={asset.format === 'SVG' ? '下载为 PNG' : '下载原图'}
          disabled={failed}
          onClick={download}
        >
          <Download />
          下载
        </button>
      </header>
      <div
        className="asset-viewport"
        tabIndex={-1}
        ref={viewport}
        onDoubleClick={() => setZoom(zoom === 100 ? 200 : 100)}
      >
        {failed ? (
          <span>无法预览这张图片</span>
        ) : (
          <img
            src={asset.src}
            alt={name}
            style={
              dimensions
                ? { width: 'min(' + zoom + 'cqw, ' + (zoom * dimensions.width) / dimensions.height + 'cqh)' }
                : { visibility: 'hidden' }
            }
            onLoad={({ currentTarget }) =>
              setDimensions({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })
            }
            onError={() => setFailed(true)}
          />
        )}
      </div>
      <footer>
        <div className="asset-metadata">
          <b title={name}>{name}</b>
          <small>
            {dimensions && dimensions.width + ' × ' + dimensions.height + ' px'}
            {bytes !== undefined && ' · ' + byteSize(bytes)}
          </small>
        </div>
        <div className="asset-controls">
          <div role="group" aria-label="图片缩放">
            <button
              className="icon"
              aria-label="缩小"
              title="缩小 (-)"
              onClick={shrink}
              disabled={zoom <= 25}
            >
              <Minus />
            </button>
            <button title="适应窗口 (0)" aria-label="重置缩放" onClick={reset}>
              {zoom}%
            </button>
            <button className="icon" aria-label="放大" title="放大 (+)" onClick={grow} disabled={zoom >= 500}>
              <Plus />
            </button>
          </div>
          {attach && (
            <button className="panel-action blue" disabled={failed} onClick={attach}>
              <Plus />
              添加到聊天
            </button>
          )}
        </div>
      </footer>
    </section>
  )
}

function AssetCard({
  asset,
  generated,
  selected,
  select,
  inspect,
  openRef,
  download,
}: {
  asset: Asset
  generated?: GeneratedImage
  selected: boolean
  select: () => void
  inspect: () => void
  openRef?: React.Ref<HTMLButtonElement>
  download: () => void
}) {
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const name = generated?.name ?? asset.name
  const title = '下载 ' + name + ' 为 PNG'
  return (
    <article className="asset-card" data-layer={generated?.layer}>
      <div className="asset-item">
        <button
          className="asset-open"
          ref={openRef}
          aria-label={'查看素材 · ' + name}
          onClick={inspect}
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
        </button>
        <button
          className="asset-select"
          aria-label={'选择 ' + name}
          aria-pressed={selected}
          onClick={select}
          disabled={failed}
        >
          <span className="asset-caption">
            <b title={asset.name}>{name}</b>
            <small>{asset.format}</small>
          </span>
          {selected && <Check className="asset-check" />}
        </button>
      </div>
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
  attachAsset,
}: {
  file: Pick<AppFile, 'html'>
  warn: Props['warn']
  project?: Project
  attachAsset?: Props['attachAsset']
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
  const [inspected, inspect] = useState<Asset>()
  const selectedButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!inspected) selectedButton.current?.focus()
  }, [inspected])
  const [packing, setPacking] = useState(false)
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
  const attach = (asset: Asset) => {
    const { selector } = asset
    if (!attachAsset || selector.length > 2048) return
    const name = layers.get(asset.src)?.name ?? asset.name
    const text = name.replace(/\s+/g, ' ').trim().slice(0, 80)
    return () => attachAsset({ label: '素材', text: /^data:/i.test(text) ? asset.format : text, selector })
  }
  const attachSelected = current && attach(current)
  const download = (asset: Asset, asPng = true) =>
    exportAsset(asset, layers.get(asset.src), asPng)
      .then(({ blob, name }) => saveBlob(blob, name))
      .catch(() => warn('这张图片无法导出。'))
  const downloadAll = async () => {
    if (!assets?.length || packing) return
    setPacking(true)
    try {
      saveBlob(await archiveAssets(assets, layers), '全部素材.zip')
    } catch {
      warn('素材打包失败，请尝试单独下载。')
    } finally {
      setPacking(false)
    }
  }
  if (inspected && visible?.includes(inspected)) {
    const index = visible.indexOf(inspected)
    return (
      <AssetViewer
        key={index}
        asset={inspected}
        generated={layers.get(inspected.src)}
        index={index}
        count={visible.length}
        close={() => {
          select(inspected)
          inspect(undefined)
        }}
        move={(delta) => inspect(visible[(index + delta + visible.length) % visible.length])}
        download={() => download(inspected, false)}
        attach={attach(inspected)}
      />
    )
  }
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
        <div className="asset-actions">
          {attachSelected && (
            <button onClick={attachSelected}>
              <Plus />
              添加到聊天
            </button>
          )}
          <button
            onClick={downloadAll}
            disabled={packing || !assets?.length}
            title="所有素材打包为 ZIP，SVG 转为 PNG"
          >
            <Download />
            {packing ? '打包中…' : '下载所有素材'}
          </button>
        </div>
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
              inspect={() => inspect(asset)}
              openRef={asset === current ? selectedButton : undefined}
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
