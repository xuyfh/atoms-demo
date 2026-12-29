import { useEffect, useRef, useState } from 'react'
import {
  AppWindow,
  Check,
  CircleCheck,
  Clapperboard,
  Copy,
  ExternalLink,
  Gamepad2,
  Link2,
  LoaderCircle,
  Presentation,
  Share2,
} from 'lucide-react'
import type { AppFile } from './model'
import { Dialog } from './Dialogs'
import { publicationUrl, publish } from './publish'
import './publish.css'

const examples = [
  [
    ['video', '视频', Clapperboard],
    ['game', '游戏', Gamepad2],
  ],
  [
    ['web', '网站', AppWindow],
    ['slides', '幻灯片', Presentation],
  ],
] as const

function Posters() {
  return (
    <div className="publish-posters" role="img" aria-label="网页作品示例：视频、网站、游戏和幻灯片">
      {examples.map((column) => (
        <div key={column[0][0]}>
          {column.map(([kind, title, Icon]) => (
            <div key={kind} className={'publish-poster ' + kind}>
              <b>
                <Icon />
                {title}
              </b>
              <img src={'./publish/' + kind + '.svg'} alt="" />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

interface Props {
  file: AppFile
  version: number
  dual: boolean
  close: () => void
  remember: (fragment: string) => void
}
export function PublishDialog({ file, version, dual, close, remember }: Props) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const link = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  const href = file.published ? publicationUrl(file.published) : ''
  const label = 'v' + version + (dual ? ' · 方案 ' + file.opts.variant : '')
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  async function launch() {
    if (working) return
    setWorking(true)
    setError('')
    try {
      const fragment = await publish(file.html)
      if (active.current) remember(fragment)
    } catch (e) {
      setError(e instanceof Error ? e.message : '发布失败，请重试。')
    } finally {
      setWorking(false)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(href)
      setCopied(true)
      setError('')
    } catch {
      link.current?.focus()
      link.current?.select()
      setError('浏览器未允许自动复制，已选中完整链接，请手动复制。')
    }
  }
  async function share() {
    try {
      await navigator.share({ title: file.title, url: href })
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError'))
        setError('系统分享不可用，请复制链接。')
    }
  }
  return (
    <Dialog title={href ? '作品已上线' : '你的 app 已准备好上线'} onClose={close} className="publication">
      {!href ? (
        <>
          <Posters />
          <div className="publish-file">
            <span>{file.title}</span>
            <small>{label}</small>
          </div>
          <p className="publish-note">
            任何拿到链接的人都能打开作品、查看网页源码。仅分享当前页面，不含对话和预览数据。请先检查页面中是否有隐私信息。
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="publish-actions">
            <button onClick={close}>稍后</button>
            <button className="go-live" onClick={launch} disabled={working}>
              {working ? (
                <>
                  <LoaderCircle /> 正在发布
                </>
              ) : (
                '立即上线'
              )}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="publish-confirm" role="status">
            <CircleCheck />
            <div>
              <b>{file.title}</b>
              <small>{label} · 持链接可访问</small>
            </div>
          </div>
          <p className="publish-note">访客无需登录即可使用。后续修改会生成新链接，已发出的链接无法撤回。</p>
          <label className="publish-address">
            <Link2 />
            <input
              value={href}
              ref={link}
              aria-label="作品链接"
              readOnly
              onClick={(e) => e.currentTarget.select()}
            />
          </label>
          {href.length > 2000 && (
            <small className="long-link">
              链接包含压缩的网页源码。部分聊天工具会截断长链接，发送时请保留完整地址。
            </small>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="publish-actions">
            <a href={href} target="_blank" rel="noopener noreferrer">
              <ExternalLink />
              打开作品
            </a>
            <button className="go-live" onClick={copy}>
              {copied ? (
                <>
                  <Check />
                  已复制
                </>
              ) : (
                <>
                  <Copy />
                  复制链接
                </>
              )}
            </button>
          </div>
          {typeof navigator.share === 'function' && (
            <button className="system-share" onClick={share}>
              <Share2 />
              系统分享
            </button>
          )}
        </>
      )}
    </Dialog>
  )
}
