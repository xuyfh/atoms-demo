import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, Copy, Globe2, Link2, Plus, RotateCw, Trash2 } from 'lucide-react'
import { cloud, type Role } from './cloud-api'
import './cloud-domains.css'

type Props = { projectId: string; role: Role; version: number; epoch: number }
type Domain = { id: string; hostname: string; verified: boolean; txt?: string; value?: string }
type Status = {
  site?: { url: string }
  publication: { version: number; updated: number } | null
  target: string
  domains: Domain[]
}
type Version = { version: number; author: string; updated: number }
type Action =
  | { kind: 'publish'; version: number }
  | { kind: 'unpublish'; version: number }
  | { kind: 'detach'; domain: Domain }

function CopyValue({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (status) {
      const t = setTimeout(() => setStatus(''), 2200)
      return () => clearTimeout(t)
    }
  }, [status])
  return (
    <span className="cd-copy">
      <input
        readOnly
        aria-label={label}
        value={value}
        ref={field}
        onClick={(e) => e.currentTarget.select()}
      />
      <button
        type="button"
        title={'复制' + label}
        aria-label={'复制' + label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            setStatus('已复制')
          } catch {
            field.current?.select()
            setStatus('请手动复制')
          }
        }}
      >
        {status === '已复制' ? <Check /> : <Copy />}
      </button>
      {status && <small role="status">{status}</small>}
    </span>
  )
}
function Visit({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      打开作品
      <ArrowUpRight />
    </a>
  )
}

function SiteDomain({ url, owner }: { url: string; owner: boolean }) {
  const [host, setHost] = useState('')
  const [result, setResult] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const input = host.trim()
  let name = ''
  if (/^[\p{L}\p{M}\p{N}.\-]+$/u.test(input)) {
    try {
      const parsed = new URL('https://' + input).hostname.replace(/\.$/, '')
      if (
        parsed.length <= 253 &&
        parsed.includes('.') &&
        /[a-z]/.test(parsed.split('.').at(-1)!) &&
        parsed.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))
      )
        name = parsed
    } catch {
      /* input is incomplete */
    }
  }
  const request = name
    ? '请在 ChatGPT Sites 中将 ' +
      name +
      ' 绑定到站点 ' +
      url +
      '，提供需要配置的 DNS 记录，并在配置完成后检查域名与 HTTPS 证书状态。'
    : ''
  return (
    <div className="cd-domain">
      <strong>ChatGPT Sites 站点</strong>
      <CopyValue value={url} label="站点地址" />
      <p>
        域名绑定到整个站点。发布后，单个作品通过内置链接打开。站点所有者可通过 ChatGPT Sites 添加域名、获取
        DNS 记录和核对证书。
      </p>
      {owner && (
        <>
          <label>
            待绑定域名
            <input
              className="cd-host"
              placeholder="www.example.com"
              value={host}
              maxLength={253}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setHost(event.target.value)
                setResult('')
              }}
            />
          </label>
          {input && !name && <small>请输入完整域名，不含协议、端口或路径。</small>}
          {request && <textarea ref={field} aria-label="域名绑定请求" rows={4} readOnly value={request} />}
          <div className="cd-row">
            <button
              disabled={!request}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(request)
                  setResult('已复制，请交给站点所有者处理。')
                } catch {
                  field.current?.select()
                  setResult('请手动复制请求。')
                }
              }}
            >
              <Copy />
              复制域名绑定请求
            </button>
            {result && <small role="status">{result}</small>}
          </div>
          <small>复制后不会自动发送请求或修改 DNS 记录。</small>
        </>
      )}
    </div>
  )
}

export function CloudDomains(props: Props) {
  return <DomainManager {...props} key={props.projectId + props.role} />
}

function DomainManager({ projectId, role, version, epoch }: Props) {
  const owner = role === 'owner'
  const path = '/projects/' + encodeURIComponent(projectId)
  const base = path + '/domains'
  const appUrl = new URL('./view.html#live=' + projectId, location.href).href
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const [state, setState] = useState<Status>()
  const [versions, setVersions] = useState<Version[]>([])
  const [chosen, choose] = useState<number>()
  const [hostname, type] = useState('')
  const [busy, setBusy] = useState('')
  const [pending, confirm] = useState<Action>()
  const [error, warn] = useState('')
  const [retry, refresh] = useState(0)
  const read = useRef(0)
  const selected = chosen ?? version
  const published = state?.publication
  // A second tab can detach the domain or change the live version while
  // confirmation is open. A stale confirmation must not block all controls.
  const stale =
    (pending?.kind === 'detach' && !state?.domains.some((d) => d.id === pending.domain.id)) ||
    (pending?.kind === 'unpublish' && pending.version !== published?.version)
  const action = stale ? undefined : pending
  useEffect(() => {
    const sequence = ++read.current
    cloud<Status>(base)
      .then((next) => {
        if (sequence === read.current) setState(next)
      })
      .catch((e) => {
        if (sequence === read.current) warn(e.message)
      })
    return () => {
      read.current++
    }
  }, [base, epoch, retry])
  useEffect(() => {
    if (!owner) return
    let active = true
    cloud<{ versions: Version[] }>(path + '/versions')
      .then((data) => {
        if (active) setVersions(data.versions)
      })
      .catch(() => {
        if (active) setVersions([])
      })
    return () => {
      active = false
    }
  }, [owner, path, version])
  async function change(suffix: string, method: string, body?: unknown) {
    if (!owner || busy) return
    setBusy(suffix || 'add')
    warn('')
    try {
      const next = await cloud<Status>(base + suffix, method, body)
      read.current++
      setState(next)
      if (!suffix) type('')
      confirm(undefined)
    } catch (e) {
      warn(e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      setBusy('')
      refresh((n) => n + 1)
    }
  }
  function apply() {
    if (action?.kind === 'publish') return change('/publication', 'PUT', { version: action.version })
    if (action?.kind === 'unpublish') return change('/publication', 'DELETE')
    if (action?.kind === 'detach') return change('/' + action.domain.id, 'DELETE')
  }
  const confirmation = action && (
    <div className="cd-confirm" role="group" aria-label="确认变更">
      <p>
        {action.kind === 'publish'
          ? '发布 v' + action.version + ' 后，持链接者可以访问页面及其源码。请先检查隐私信息。'
          : action.kind === 'unpublish'
            ? '下线后，线上作品将停止提供访问。项目和保存的版本会保留。'
            : '将停止通过 ' +
              action.domain.hostname +
              ' 展示作品。请同时到 DNS 服务商删除相应的 CNAME 和 TXT 记录。'}
      </p>
      <div className="cd-row">
        <button disabled={!!busy} onClick={() => confirm(undefined)}>
          取消
        </button>
        <button
          className={action.kind === 'publish' ? 'cd-primary' : 'cd-danger'}
          disabled={!!busy}
          onClick={apply}
        >
          {busy
            ? '处理中…'
            : action.kind === 'publish'
              ? '确认发布'
              : action.kind === 'unpublish'
                ? '确认下线'
                : '确认解绑'}
        </button>
      </div>
    </div>
  )
  return (
    <section className="cloud-domains" aria-label="发布与域名">
      <div className="cd-title">
        <h2>发布与域名</h2>
        <button
          title="刷新发布状态"
          aria-label="刷新发布状态"
          disabled={!!busy}
          onClick={() => {
            warn('')
            refresh((n) => n + 1)
          }}
        >
          <RotateCw />
        </button>
      </div>
      {error && (
        <div className="cd-warning" role="alert">
          {error}
        </div>
      )}
      {!state ? (
        !error && <p role="status">正在读取发布状态…</p>
      ) : (
        <>
          <div className="cd-release">
            <div className="cd-row">
              <span className="cd-glyph">
                <Globe2 />
              </span>
              <strong>线上应用版本</strong>
              <span className={'cd-status' + (published ? ' cd-active' : '')}>
                {published ? '已上线 · v' + published.version : '未发布'}
              </span>
            </div>
            <p>
              {published
                ? '已发布于 ' +
                  new Date(published.updated).toLocaleString('zh-CN') +
                  '。修改项目后，线上内容保持不变，直到再次发布。'
                : '选择一个保存的版本发布。后续可以随时更新线上版本或下线。'}
            </p>
            {owner ? (
              <div className="cd-row">
                <label className="cd-version">
                  <select
                    aria-label="选择上线版本"
                    disabled={!!busy || !!action}
                    value={selected}
                    onChange={(e) => choose(Number(e.target.value))}
                  >
                    {!versions.some((v) => v.version === version) && (
                      <option value={version}>v{version} · 当前版本</option>
                    )}
                    {versions.map((v) => (
                      <option key={v.version} value={v.version}>
                        v{v.version} · {v.version === version ? '当前版本' : v.author}
                      </option>
                    ))}
                  </select>
                  <ChevronDown />
                </label>
                <button
                  className="cd-primary"
                  disabled={!!busy || !!action || published?.version === selected}
                  onClick={() => {
                    warn('')
                    confirm({ kind: 'publish', version: selected })
                  }}
                >
                  {published ? (published.version === selected ? '已上线' : '更新发布') : '发布应用'}
                </button>
                {published && (
                  <button
                    disabled={!!busy || !!action}
                    onClick={() => {
                      warn('')
                      confirm({ kind: 'unpublish', version: published.version })
                    }}
                  >
                    下线
                  </button>
                )}
              </div>
            ) : (
              <small>仅项目所有者可发布应用。</small>
            )}
            {action?.kind !== 'detach' && confirmation}
            {published && (
              <div className="cd-link">
                <div className="cd-row">
                  <strong>内置链接</strong>
                  <Visit url={appUrl} />
                </div>
                <CopyValue value={appUrl} label="内置链接" />
                {local && <small>此工作台运行在本机，内置链接仅限本机访问。</small>}
              </div>
            )}
          </div>
          <div className="cd-row">
            <Link2 />
            <strong>自定义域名</strong>
          </div>
          {state.site && <SiteDomain url={state.site.url} owner={owner} />}
          {!state.site && owner && (
            <>
              <p>绑定独立子域名后，访客可以直接打开线上版本。请保留两条 DNS 记录，服务会定期复核。</p>
              <form
                className="cd-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (hostname.trim() && !action) void change('', 'POST', { hostname: hostname.trim() })
                }}
              >
                <input
                  className="cd-host"
                  aria-label="自定义域名"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="app.example.com"
                  value={hostname}
                  disabled={!!busy}
                  onChange={(e) => type(e.target.value)}
                />
                <button disabled={!hostname.trim() || !!busy || !!action} type="submit">
                  <Plus />
                  添加域名
                </button>
              </form>
              {!state.target && (
                <p className="cd-hint">
                  当前服务器还没有公网目标。可以先生成 TXT 记录，请管理员部署 HTTPS 并配置 FORMA_DOMAIN_TARGET
                  后再验证。
                </p>
              )}
            </>
          )}
          {!state.site && !owner && !state.domains.length && <p>尚未绑定自定义域名。</p>}
          {state.domains.map((domain) => {
            const verifying = busy === '/' + domain.id + '/verify'
            return (
              <div className="cd-domain" key={domain.id}>
                <div className="cd-row">
                  <strong>{domain.hostname}</strong>
                  <span className={'cd-status' + (domain.verified ? ' cd-active' : '')}>
                    {domain.verified ? '已验证' : '待验证'}
                  </span>
                  {published && domain.verified && <Visit url={'https://' + domain.hostname + '/'} />}
                </div>
                {owner && (
                  <>
                    <details open={!domain.verified}>
                      <summary>DNS 记录</summary>
                      <p>
                        在域名服务商处添加以下记录。若服务商自动补全域名，只填主机名前缀。CNAME 请关闭代理。
                      </p>
                      <dl>
                        <dt>TXT · 主机名</dt>
                        <dd>
                          <CopyValue label="TXT 主机名" value={domain.txt!} />
                        </dd>
                        <dt>TXT · 值</dt>
                        <dd>
                          <CopyValue label="TXT 验证值" value={domain.value!} />
                        </dd>
                        <dt>CNAME · 主机名</dt>
                        <dd>
                          <CopyValue label="CNAME 主机名" value={domain.hostname} />
                        </dd>
                        <dt>CNAME · 目标</dt>
                        <dd>
                          {state.target ? (
                            <CopyValue label="CNAME 目标" value={state.target} />
                          ) : (
                            <small>待管理员配置</small>
                          )}
                        </dd>
                      </dl>
                    </details>
                    <div className="cd-row">
                      <button
                        className={domain.verified ? '' : 'cd-primary'}
                        disabled={!state.target || !!busy || !!action}
                        onClick={() => void change('/' + domain.id + '/verify', 'POST')}
                      >
                        {verifying ? '正在验证…' : domain.verified ? '重新验证' : '验证域名'}
                      </button>
                      <button
                        disabled={!!busy || !!action}
                        onClick={() => {
                          warn('')
                          confirm({ kind: 'detach', domain })
                        }}
                      >
                        <Trash2 />
                        解绑
                      </button>
                    </div>
                    {action?.kind === 'detach' && action.domain.id === domain.id && confirmation}
                  </>
                )}
              </div>
            )
          })}
        </>
      )}
    </section>
  )
}
