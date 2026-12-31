import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Terminal,
  ChevronRight,
  CircleAlert,
  Download,
  ImageOff,
  History,
  Laptop,
  Pencil,
  Plus,
  Trash2,
  X,
  Globe,
  Server,
  Folder,
  RotateCcw,
} from 'lucide-react'
import { providers, type Service } from './engine'
import { deskTeamUsage, type GuestAccess } from './desk-client'
import { labels, type Project, type Revision, type Mode, type GeneratedImage } from './model'
import { teamUsage } from './team'
import { imageFormat } from './inline-image.mjs'

export function Dialog({
  title,
  onClose,
  children,
  className,
}: {
  className?: string
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      className={className}
      ref={ref}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
      aria-label={title}
    >
      <div className="dialog-inner">
        <div className="dialog-title">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={onClose}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

function artworkInfo(image: GeneratedImage) {
  const format = image.src && imageFormat(image.src)
  const label = format === 'png' ? 'PNG' : format === 'webp' ? 'WebP' : ''
  if (image.thumbnail) return { format, text: '缩略图 · ' + label }
  return { format, text: image.width + ' × ' + image.height + (label ? ' · ' + label : '') }
}

// During playback only the clock changes, not the full-resolution source.
export const ArtworkSize = memo(function ArtworkSize({ image }: { image: GeneratedImage }) {
  return <span>{artworkInfo(image).text}</span>
})

export function ArtworkDialog({ image, onClose }: { image: GeneratedImage; onClose: () => void }) {
  const original = useRef<HTMLImageElement>(null)
  const [cell, select] = useState<{ index: number; src: string }>()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const { columns = 0, rows = 0, width = 0, height = 0 } = image
  const { format, text } = useMemo(() => artworkInfo(image), [image])
  const count = image.thumbnail ? 0 : columns * rows
  const size = count ? width / columns : 0

  function showCell(index: number) {
    const source = original.current
    if (!source || !ready) return
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    try {
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error()
      ctx.drawImage(
        source,
        (index % columns) * size,
        Math.floor(index / columns) * size,
        size,
        size,
        0,
        0,
        size,
        size,
      )
      const src = canvas.toDataURL('image/png')
      if (src === 'data:,') throw Error()
      select({ index, src })
      setError('')
    } catch {
      setError('这张图片无法单独导出。')
    }
  }

  // The mobile layout hides one of the two panes. A modal inside that pane
  // would turn invisible on rotation while still blocking the entire page.
  return createPortal(
    <Dialog className="artwork-dialog" title={image.name} onClose={onClose}>
      <div className="artwork-view" data-sheet={!!count}>
        <img
          ref={original}
          src={image.src}
          alt={image.name}
          hidden={!!cell}
          onError={() => setError('图片无法预览')}
          onLoad={({ currentTarget: img }) => {
            if (
              count &&
              (img.naturalWidth !== width ||
                img.naturalHeight !== height ||
                size > 4096 ||
                !Number.isInteger(size) ||
                size !== height / rows)
            )
              setError('图集尺寸不符，无法分格。')
            else setReady(true)
          }}
        />
        {cell && <img src={cell.src} alt={'第 ' + (cell.index + 1) + ' 格'} />}
      </div>
      {count > 0 && (
        <div className="artwork-cells" role="group" aria-label="图集分格">
          <button aria-pressed={!cell} onClick={() => select(undefined)}>
            整张
          </button>
          {Array.from({ length: count }, (_, index) => (
            <button
              key={index}
              aria-label={'查看第 ' + (index + 1) + ' 格'}
              data-sheet
              aria-pressed={cell?.index === index}
              disabled={!ready}
              onClick={() => showCell(index)}
            >
              <img
                alt=""
                src={image.src}
                style={{
                  width: columns * 100 + '%',
                  height: rows * 100 + '%',
                  left: -(index % columns) * 100 + '%',
                  top: -Math.floor(index / columns) * 100 + '%',
                }}
              />
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="artwork-error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <span>{cell ? '第 ' + (cell.index + 1) + ' 格 · ' + size + ' × ' + size + ' · PNG' : text}</span>
        <a
          href={cell?.src ?? (format ? image.src : undefined)}
          download={image.id + (cell ? '-' + (cell.index + 1) + '.png' : '.' + format)}
        >
          <Download />
          {cell ? '下载单格' : image.thumbnail ? '下载缩略图' : '下载图片'}
        </a>
      </footer>
    </Dialog>,
    document.body,
  )
}

export function Artwork({ image, pause }: { image: GeneratedImage; pause?: () => void }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState(false)
  if (!image.src) return null
  if (error)
    return (
      <span className="artwork-error">
        <ImageOff />
        图片无法预览
      </span>
    )
  return (
    <>
      <button
        className="artwork-thumbnail"
        data-sheet={!!image.columns}
        aria-label={'查看大图 · ' + image.name}
        aria-haspopup="dialog"
        onClick={() => {
          pause?.()
          setOpen(true)
        }}
      >
        <img src={image.src} alt={image.name} onError={() => setError(true)} />
      </button>
      {open && <ArtworkDialog image={image} onClose={() => setOpen(false)} />}
    </>
  )
}

export function Settings({
  service,
  models,
  codex,
  guest,
  onSave,
  close,
}: {
  service: Service
  models: string[]
  codex: boolean
  guest?: GuestAccess
  onSave: (s: Service) => void
  close: () => void
}) {
  const [s, set] = useState(service)
  const modes: { id: Mode; label: string; icon: ReactNode; sub: string }[] = [
    { id: 'local', label: '本地引擎', icon: <Laptop />, sub: '离线模板生成与样式调整' },
    ...(codex
      ? [
          {
            id: 'codex' as const,
            label: 'Codex CLI',
            icon: <Terminal />,
            sub: '本机已登录的 Codex · 自由生成与修改',
          },
        ]
      : []),
    ...(models.length
      ? [
          {
            id: 'cloud' as const,
            label: guest ? models[0] : '服务端模型',
            icon: <Server />,
            sub: guest
              ? guest.public
                ? '公开体验 · 免登录，无需密钥'
                : '专属邀请 · 已授权此浏览器'
              : models.join(' / '),
          },
        ]
      : []),
    { id: 'direct', label: '连接大模型', icon: <Globe />, sub: '自带 API Key · 自由生成与多轮修改' },
  ]
  return (
    <Dialog title="模型设置" onClose={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onSave(s)
        }}
      >
        {modes.map((m) => (
          <button
            type="button"
            className={'choice ' + (s.mode === m.id ? 'selected' : '')}
            key={m.id}
            onClick={() => set({ ...s, mode: m.id, key: m.id === 'direct' ? s.key : '' })}
          >
            {m.icon}
            <span>
              <b>{m.label}</b>
              <small>{m.sub}</small>
            </span>
            {s.mode === m.id && <Check />}
          </button>
        ))}
        {s.mode === 'local' && (
          <p className="muted">
            在浏览器内匹配模板，不调用大模型。支持{Object.values(labels).join('、')}
            。双方案模式会生成两种排版。
          </p>
        )}
        {s.mode === 'codex' && (
          <p className="muted">
            本机服务会把需求和当前网页源码交给 Codex CLI，使用已登录账号的额度。Codex
            可在临时目录中读写网页、检查脚本。公开进度和操作记录随版本保存在当前浏览器。双方案会并行运行两个任务。单人模式格式检查失败时最多重试一次。团队模式按需启动子代理。
            {teamUsage}普通分层场景需要 3
            次生图。开礼盒游戏会在原背景左右各扩图一次，最终得到全景背景、盒身、盒盖和奖品 4 份素材。
          </p>
        )}
        {s.mode === 'cloud' && guest && (
          <>
            <p className="muted">
              {guest.public ? '打开工作台即可体验，无需安装 Codex。' : '请勿转发专属邀请链接。'}
              请求会发送到主理人的 Mac 与 Codex。请勿输入敏感信息。协作空间需要单独登录和项目邀请。
            </p>
            {guest.team && (
              <p className="muted">
                远程团队按需求生成网页。需要多人共享时会生成后端规则并接入云数据库，持链接者可查看记录。普通页面的数据保存在本浏览器。
                Mike 分配任务，可用 @ 指定成员。{deskTeamUsage}迭代时，主机会读取对应的原版网页。
              </p>
            )}
            <p className="muted">
              单人模式发送匹配的任务类型和参数，迭代时还会发送上一版网页。
              修改会沿用原来的生成模式。手动编辑后，请切回原版继续远程迭代。
            </p>
            <p className="muted">
              {guest.trial
                ? guest.trialRetry
                  ? '验收专用邀请，2 次团队任务和 1 次补测。'
                  : '验收专用邀请，共 2 次团队任务。'
                : '每位访客每天最多 6 次，全站 24 次，UTC 00:00 刷新。单人双方案使用 2 次。'}
              已受理的请求即使停止或失败也会计次。
              {guest.expiresAt && (
                <>
                  {guest.public ? '公开试用截至 ' : '授权截至 '}
                  {new Date(guest.expiresAt).toLocaleString('zh-CN', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                  （本地时间）。
                </>
              )}
            </p>
          </>
        )}
        {s.mode === 'cloud' && !guest && (
          <p className="muted">需求与当前版本源码会发送给本站配置的模型。双方案模式会分别请求两次。</p>
        )}
        {s.mode === 'direct' && (
          <div className="options">
            <label>
              模型服务
              <select
                value={s.provider}
                onChange={(e) =>
                  set({ ...s, provider: e.target.value as Service['provider'], key: '', a: '', b: '' })
                }
              >
                {Object.keys(providers).map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              API Key
              <input
                autoComplete="off"
                type="password"
                required
                value={s.key}
                onChange={(e) => set({ ...s, key: e.target.value })}
                placeholder="仅当前页面有效"
              />
            </label>
            <label>
              模型 A
              <input
                required
                value={s.a}
                onChange={(e) => set({ ...s, a: e.target.value })}
                placeholder="填写服务商提供的模型 ID"
              />
            </label>
            <label>
              模型 B（可选）
              <input
                value={s.b}
                onChange={(e) => set({ ...s, b: e.target.value })}
                placeholder="留空将使用模型 A 的另一种设计"
              />
            </label>
            <label className="repair">
              <input
                type="checkbox"
                checked={!!s.repair}
                onChange={(e) => set({ ...s, repair: e.target.checked })}
              />
              试运行发现问题时自动修复一次
            </label>
            <p className="muted">
              仅在本页内存中使用密钥，刷新即清除。生成时浏览器会向 {new URL(providers[s.provider]).hostname}{' '}
              发送密钥、需求与当前源码，可能产生费用。双方案会发出两个请求，开启修复后每个方案最多增加一次计费请求。需要服务商允许浏览器跨域访问。
            </p>
          </div>
        )}
        <button className="primary full" disabled={s.mode === 'direct' && !(s.key.trim() && s.a.trim())}>
          应用设置
        </button>
      </form>
    </Dialog>
  )
}
export function Projects({
  projects,
  selected,
  select,
  rename,
  remove,
  create,
  close,
}: {
  projects: Project[]
  selected: string
  select: (p: Project) => void
  rename: (p: Project, value: string) => void
  remove: (p: Project) => void
  create: () => void
  close: () => void
}) {
  const [edit, setEdit] = useState(''),
    [name, setName] = useState(''),
    [del, setDel] = useState('')
  return (
    <Dialog title="我的项目" onClose={close}>
      <button className="primary full" onClick={create}>
        <Plus />
        新建项目
      </button>
      <div className="list">
        {projects.map((p) => (
          <div key={p.id} className={'project ' + (p.id === selected ? 'highlight' : '')}>
            {edit === p.id ? (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (name.trim()) {
                    rename(p, name.trim())
                    setEdit('')
                  }
                }}
              >
                <input
                  aria-label="项目名称"
                  autoFocus
                  maxLength={48}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <button className="icon" aria-label="保存名称">
                  <Check />
                </button>
                <button type="button" className="icon" onClick={() => setEdit('')} aria-label="取消">
                  <X />
                </button>
              </form>
            ) : del === p.id ? (
              <div className="row">
                <CircleAlert />
                <span>删除项目和所有版本？</span>
                <button onClick={() => setDel('')}>取消</button>
                <button
                  className="danger"
                  onClick={() => {
                    remove(p)
                    setDel('')
                  }}
                >
                  确认删除
                </button>
              </div>
            ) : (
              <>
                <button className="project-main" onClick={() => select(p)}>
                  <Folder />
                  <span>
                    <b>{p.name}</b>
                    <small>{p.versions.length} 个版本</small>
                  </span>
                </button>
                <button
                  className="icon"
                  aria-label="重命名"
                  onClick={() => {
                    setEdit(p.id)
                    setName(p.name)
                    setDel('')
                  }}
                >
                  <Pencil />
                </button>
                <button
                  className="icon"
                  aria-label="删除项目"
                  onClick={() => {
                    setDel(p.id)
                    setEdit('')
                  }}
                >
                  <Trash2 />
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      <p className="muted">
        项目保存在当前浏览器。云应用的共享记录另存于服务端，清除浏览器数据会丢失本机身份。
      </p>
    </Dialog>
  )
}
export function HistoryList({
  project,
  choose,
  close,
}: {
  project: Project
  choose: (n: number) => void
  close: () => void
}) {
  const list = project.versions
  const parent = (rev: Revision) =>
    rev.parent ? list.findIndex((v) => v.files.some((f) => f.id === rev.parent)) + 1 : 0
  return (
    <Dialog title="版本历史" onClose={close}>
      <p className="muted">回到任意版本继续创作。已有版本和其中的应用数据会保留。</p>
      <div className="list">
        {[...list].reverse().map((v, i) => {
          const idx = list.length - 1 - i,
            now = project.active === idx
          return (
            <button className={'version ' + (now ? 'highlight' : '')} key={v.id} onClick={() => choose(idx)}>
              {now ? <History /> : <RotateCcw />}
              <span>
                <b>
                  v{idx + 1} {now ? ' · 当前版本' : ''}
                </b>
                <small>
                  {new Date(v.time).toLocaleString('zh-CN', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {parent(v) ? ' · 基于 v' + parent(v) : ''}
                </small>
                <em>{v.prompt}</em>
              </span>
              <ChevronRight />
            </button>
          )
        })}
      </div>
    </Dialog>
  )
}
