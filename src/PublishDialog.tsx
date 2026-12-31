import { useEffect, useRef, useState } from 'react'
import {
  AppWindow,
  Check,
  CircleCheck,
  Clapperboard,
  Copy,
  ExternalLink,
  Download,
  Gamepad2,
  Link2,
  LoaderCircle,
  Presentation,
  Share2,
} from 'lucide-react'
import type { AppFile } from './model'
import { Dialog } from './Dialogs'
import { publicationUrl, publish } from './publish'
import { LinkTooLong } from './share-codec'
import { publishLarge, receiveShare, shareMode, type PendingShare } from './share-bridge'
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

function Disclosure() {
  return (
    <p className="publish-note">
      浏览器仅加密当前页面，上传的密文存入公开仓库 xuyfh/atoms-demo 的独立分支 forma-shares。
      密钥保留在分享链接中，拿到链接的人可以查看作品和源码。上传后难以撤销。
    </p>
  )
}

export function ShareReceiver() {
  const [pending, setPending] = useState<PendingShare>()
  const [message, setMessage] = useState('正在核对在线工作台的发布请求…')
  useEffect(() => {
    document.title = '确认加密发布 · Forma'
    receiveShare().then(setPending, (err) => setMessage(err.message))
  }, [])
  async function confirm(share: PendingShare) {
    setPending(undefined)
    setMessage('正在上传加密作品，请保持两个页面打开…')
    try {
      await share.approve()
      setMessage('已发布，请回到在线工作台复制链接。')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '发布失败，请重试。')
    }
  }
  return (
    <main className="share-receiver">
      <section>
        <img src="./mark.svg" width="32" height="32" alt="Forma" />
        <h1>确认加密发布</h1>
        {pending ? (
          <>
            <div className="publish-file">
              <span>https://xuyfh.github.io</span>
              <small>{(pending.size / 1048576).toFixed(2)} MiB</small>
            </div>
            <p className="publish-note">
              在线工作台请求使用本机 GitHub CLI 上传已加密的作品。仅当你刚刚发起了这次发布时确认。
            </p>
            <Disclosure />
            <div className="publish-actions">
              <button
                onClick={() => {
                  pending.decline()
                  setPending(undefined)
                  setMessage('已取消发布。')
                }}
              >
                取消
              </button>
              <button className="go-live" onClick={() => confirm(pending)}>
                确认上传
              </button>
            </div>
          </>
        ) : (
          <p role="status">{message}</p>
        )}
      </section>
    </main>
  )
}

interface Props {
  file: AppFile
  version: number
  dual: boolean
  close: () => void
  exportPage: () => void
  remember: (fragment: string) => void
}
export function PublishDialog({ file, version, dual, close, remember, exportPage }: Props) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [large, setLarge] = useState(false)
  const transfer = useRef<AbortController | undefined>(undefined)
  const link = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  const href = file.published ? publicationUrl(file.published) : ''
  const label = 'v' + version + (dual ? ' · 方案 ' + file.opts.variant : '')
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      transfer.current?.abort()
    }
  }, [])
  async function launch() {
    if (working) return
    setWorking(true)
    setError('')
    try {
      const task = new AbortController()
      transfer.current = task
      const fragment = file.backend
        ? 'app=1.' + file.backend
        : await (large ? publishLarge(file.html, task.signal) : publish(file.html))
      if (active.current) remember(fragment)
    } catch (e) {
      if (e instanceof LinkTooLong && shareMode()) setLarge(true)
      else if (e instanceof LinkTooLong)
        setError('作品过大，请在本机 Codex 工作台（127.0.0.1:4173）加密发布或导出 HTML。')
      else setError(e instanceof Error ? e.message : '发布失败，请重试。')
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
    <Dialog
      title={href ? '作品已上线' : large ? '加密发布大作品' : '你的 app 已准备好上线'}
      onClose={close}
      className="publication"
    >
      {!href ? (
        <>
          {!large && <Posters />}
          <div className="publish-file">
            <span>{file.title}</span>
            <small>{label}</small>
          </div>
          {large ? (
            <>
              <p className="publish-note">
                作品超出浏览器的链接长度限制。可以通过本机 Codex 工作台生成短链接，或返回导出 HTML。
              </p>
              <Disclosure />
              {shareMode() === 'bridge' && (
                <p className="publish-note">
                  请先启动本机 Codex 工作台（127.0.0.1:4173）。本页只向本机确认页发送密文，确认后才会上传。
                </p>
              )}
              <p className="publish-note">请先登录本机 GitHub CLI，账号需有仓库写入权限。</p>
              <button className="system-share" onClick={exportPage} disabled={working}>
                <Download /> 导出作品
              </button>
            </>
          ) : (
            <p className="publish-note">
              {file.backend
                ? '此应用已连接云数据库。持链接的人可查看源码和已有记录，并按应用规则写入。旧版和新版共用数据。请勿填写敏感信息。'
                : '任何拿到链接的人都能打开作品、查看网页源码。仅分享当前页面，不含对话和预览数据。请先检查页面中是否有隐私信息。'}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="publish-actions">
            <button onClick={close}>稍后</button>
            <button className="go-live" onClick={launch} disabled={working}>
              {working ? (
                <>
                  <LoaderCircle /> {large && shareMode() === 'bridge' ? '等待本机确认' : '正在发布'}
                </>
              ) : large ? (
                shareMode() === 'bridge' ? (
                  '前往本机确认'
                ) : (
                  '确认加密上传'
                )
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
          <p className="publish-note">
            {file.backend ? '已连接云数据库，持链接者共享记录。' : '访客无需登录即可使用。'}
            {file.published?.startsWith('cloud=1.') && '链接内含解密密钥，请只发给可信任的人。'}
            后续修改会生成新链接，已发出的链接无法撤回。
          </p>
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
          <div className="share-extras">
            <button className="system-share" onClick={exportPage}>
              <Download /> 导出作品
            </button>
            {typeof navigator.share === 'function' && (
              <button className="system-share" onClick={share}>
                <Share2 />
                系统分享
              </button>
            )}
          </div>
        </>
      )}
    </Dialog>
  )
}
