import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Cloud,
  CloudOff,
  Code2,
  Database,
  Download,
  Eye,
  Globe2,
  History,
  LogOut,
  Plus,
  Save,
  UsersRound,
  UserPlus,
  X,
} from 'lucide-react'
import { Dialog } from './Dialogs'
import { Preview } from './Preview'
import { CloudEditor, type EditorStatus } from './CloudEditor'
import { CloudMembers } from './CloudMembers'
import { CloudData } from './CloudData'
import { CloudDomains } from './CloudDomains'
import {
  cloud,
  CloudError,
  explain,
  roleLabels,
  type Person,
  type SharedProject,
  type Role,
} from './cloud-api'
import { MAX_HTML, PAGE_LIMIT_LABEL } from './limits.mjs'
import './cloud-studio.css'

type Props = {
  source?: { name: string; html: string }
  exit: () => void
  importFile: (name: string, html: string) => void
}
type Session = { user: Person | null; identity?: 'chatgpt'; transport: 'sse' | 'pulse' }
type Member = Person & { role: Role }
type Pulse = {
  role: Role
  userId: string
  online: string[]
  clock: number
  version: number
  members: number
  domains: number
  data: number
}
type Revision = { version: number; author: string; updated: number }
type Binding = { name: string; id: string; records?: unknown[] }
const tabs = [
  ['preview', '预览', Eye],
  ['code', '代码', Code2],
  ['data', '数据库', Database],
  ['members', '成员', UsersRound],
  ['versions', '版本历史', History],
  ['domains', '发布与域名', Globe2],
] as const
type View = (typeof tabs)[number][0]
const date = (ms: number) => new Date(ms).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
const demo =
  '<!doctype html>\n<html lang="zh-CN">\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<style>\n body{display:grid;place-content:center;min-height:100vh;margin:0;text-align:center;background:#f5f7ff;color:#233050;font:16px system-ui}\n h1{font-size:clamp(32px,6vw,76px);letter-spacing:-.04em;margin:0}\n p{color:#536ef9}\n</style>\n<p>Forma Studio</p>\n<h1>一起创作，从这里开始</h1>\n</html>'
async function readPage(file: File) {
  if (!/\.html?$/i.test(file.name)) throw Error('请选择单文件 HTML 网页。')
  if (file.size > MAX_HTML) throw Error('文件不能超过 ' + PAGE_LIMIT_LABEL + '。')
  let value: string
  try {
    value = new TextDecoder('utf8', { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw Error('无法读取，请确认网页使用 UTF-8 编码。')
  }
  if (!value.trim()) throw Error('文件为空，请重新选择网页。')
  return value
}

const inviteKey = 'forma-pending-invite'
function pendingInvite(token?: string | null) {
  try {
    if (token === undefined) return sessionStorage.getItem(inviteKey)
    if (token) sessionStorage.setItem(inviteKey, token)
    else sessionStorage.removeItem(inviteKey)
  } catch {
    /* In a restricted tab, reopen the invitation after sign-in. */
  }
  return null
}
const route = (part = '') => history.replaceState(null, '', '?team=1' + part)

export default function CloudStudio({ source, exit, importFile }: Props) {
  const [session, setSession] = useState<Session>()
  const [list, setList] = useState<SharedProject[]>()
  const [current, choose] = useState<SharedProject>()
  const [invite, setInvite] = useState(
    () => new URLSearchParams(location.hash.slice(1)).get('invite') || pendingInvite(),
  )
  const [name, setName] = useState(source?.name || '我的协作项目')
  const [upload, pick] = useState<File>()
  const [register, toggle] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [epoch, reload] = useState(0)
  const hosted = session?.identity === 'chatgpt'
  const user = session?.user
  const open = (p: SharedProject) => {
    pendingInvite(null)
    setInvite(null)
    route('#project=' + p.id)
    choose(p)
    pick(undefined)
    warn('')
  }
  const back = useCallback((message = '') => {
    route()
    setList(undefined)
    choose(undefined)
    warn(message)
    reload((n) => n + 1)
  }, [])
  useEffect(() => {
    let active = true
    async function refresh() {
      const result = await cloud<Session>('/session')
      if (!active) return
      setSession(result)
      if (!result.user || invite) return
      const { projects } = await cloud<{ projects: SharedProject[] }>('/projects')
      if (!active) return
      setList(projects)
      const pid = new URLSearchParams(location.hash.slice(1)).get('project')
      if (pid) {
        const p = projects.find((p) => p.id === pid)
        if (p) choose(p)
        else {
          route()
          warn('你没有访问这个项目的权限，请联系所有者获取邀请。')
        }
      }
    }
    refresh().catch((e) => {
      if (active) warn(explain(e))
    })
    return () => {
      active = false
    }
  }, [epoch, invite])
  async function run(task: () => Promise<void>) {
    wait(true)
    warn('')
    try {
      await task()
    } catch (e) {
      if (e instanceof CloudError && e.status === 410) pendingInvite(null)
      warn(explain(e))
    } finally {
      wait(false)
    }
  }
  if (current && user && session)
    return (
      <Room
        key={current.id}
        project={current}
        user={user}
        transport={session.transport}
        back={back}
        importFile={importFile}
      />
    )
  return (
    <div className="cs-root">
      <div className="cs-top">
        <button className="cs-btn" onClick={exit}>
          <ArrowLeft />
          本机工作台
        </button>
        <div className="cs-spacer" />
        {user && (
          <>
            <span className="cs-name">{user.name}</span>
            {hosted ? (
              <a
                className="cs-btn"
                target="_top"
                onClick={() => pendingInvite(null)}
                href={'/signout-with-chatgpt?return_to=' + encodeURIComponent('/?team=1')}
              >
                <LogOut />
                退出
              </a>
            ) : (
              <button
                className="cs-btn"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await cloud('/logout', 'POST')
                    pick(undefined)
                    setSession(undefined)
                    back()
                  })
                }
              >
                <LogOut />
                退出
              </button>
            )}
          </>
        )}
      </div>
      <div className="cs-scroll">
        <div className={'cs-lobby' + (user && !invite ? ' cs-wide' : '')}>
          <div className="cs-brand">
            <img src="./mark.svg" alt="" /> Forma
          </div>
          <h1>{invite ? '邀请你加入协作项目' : '协作空间'}</h1>
          {error && (
            <div className="cs-notice" role="alert">
              {error}{' '}
              <button
                onClick={() => {
                  warn('')
                  reload((n) => n + 1)
                }}
              >
                重新加载
              </button>
            </div>
          )}
          {!session ? (
            !error && <p>正在连接协作服务…</p>
          ) : !user ? (
            hosted ? (
              <div className="cs-login">
                <p>使用 ChatGPT 登录后，你可以创建项目，或凭邀请加入团队。只有项目成员能查看文稿和数据。</p>
                <a
                  target="_top"
                  className="cs-btn cs-blue"
                  href={
                    '/signin-with-chatgpt?return_to=' +
                    encodeURIComponent('/?team=1' + (invite ? '' : location.hash))
                  }
                  onClick={() => {
                    if (invite) pendingInvite(invite)
                  }}
                >
                  使用 ChatGPT 登录 <ArrowRight />
                </a>
              </div>
            ) : (
              <form
                className="cs-login"
                onSubmit={(e) => {
                  e.preventDefault()
                  const body = Object.fromEntries(new FormData(e.currentTarget))
                  run(async () => {
                    await cloud(register ? '/register' : '/login', 'POST', body)
                    reload((n) => n + 1)
                  })
                }}
              >
                <p>使用此服务器的独立账号{register ? '注册' : '登录'}。账号与 ChatGPT 分开管理。</p>
                <label>
                  用户名
                  <input name="name" autoComplete="username" minLength={2} maxLength={32} required />
                </label>
                <label>
                  密码
                  <input
                    name="password"
                    type="password"
                    autoComplete={register ? 'new-password' : 'current-password'}
                    placeholder="至少 12 个字符"
                    minLength={12}
                    maxLength={128}
                    required
                  />
                </label>
                <button disabled={busy} className="cs-btn cs-blue">
                  {register ? '注册并登录' : '登录'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    toggle(!register)
                    warn('')
                  }}
                >
                  {register ? '已有账号，去登录' : '注册账号'}
                </button>
              </form>
            )
          ) : invite ? (
            <div className="cs-login">
              <p>以 {user.name} 的身份加入。项目成员将看到你的显示名称。邀请链接仅可使用一次。</p>
              <button
                className="cs-btn cs-blue"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const res = await cloud<{ project: SharedProject }>('/join', 'POST', { token: invite })
                    open(res.project)
                  })
                }
              >
                接受邀请
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  pendingInvite(null)
                  setInvite(null)
                  back()
                }}
              >
                暂不加入
              </button>
            </div>
          ) : (
            <>
              <form
                className="cs-create"
                onSubmit={(e) => {
                  e.preventDefault()
                  run(async () =>
                    open(
                      (
                        await cloud<{ project: SharedProject }>('/projects', 'POST', {
                          name,
                          html: upload ? await readPage(upload) : source?.html || demo,
                        })
                      ).project,
                    ),
                  )
                }}
              >
                <label>
                  项目名称
                  <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
                </label>
                <button className="cs-btn cs-blue" disabled={busy || !name.trim()}>
                  <Plus />
                  {busy ? '正在创建…' : '创建协作项目'}
                </button>
                <div className="cs-upload">
                  <label>
                    从其他工作台导入 HTML
                    <input
                      type="file"
                      accept=".html,.htm"
                      disabled={busy}
                      onChange={(e) => {
                        const file = e.currentTarget.files?.[0]
                        if (file) pick(file)
                        e.currentTarget.value = ''
                      }}
                    />
                  </label>
                  {upload && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => pick(undefined)}
                      aria-label="取消导入"
                    >
                      <span className="cs-name">{upload.name}</span>
                      <X />
                    </button>
                  )}
                </div>
                <small>
                  {upload
                    ? '创建时会上传所选网页和项目名称。请检查文件内是否含有私密信息。'
                    : source
                      ? '将当前版本的网页和项目名称复制到协作空间。对话、其他版本和模型设置留在本机。'
                      : '从示例页面开始，或返回本机工作台打开作品后再创建。'}{' '}
                  新项目仅你可见。
                </small>
              </form>
              <h2>我的项目</h2>
              {list?.map((p) => (
                <button className="cs-project" key={p.id} onClick={() => open(p)}>
                  <span className="cs-tile">
                    <Code2 />
                  </span>
                  <span className="cs-name">
                    {p.name}
                    <small>
                      V{p.version} · {date(p.updated)}
                    </small>
                  </span>
                  <span className="cs-spacer" />
                  {roleLabels[p.role]}
                  <ChevronRight />
                </button>
              ))}
              {!list?.length && !error && (
                <p className="cs-empty">
                  {list ? '暂无项目。收到邀请后，打开邀请链接即可加入。' : '正在读取项目…'}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function useConnection(
  id: string,
  user: Person,
  transport: Session['transport'],
  initial: Role,
  back: (msg: string) => void,
) {
  const [role, setRole] = useState(initial)
  const [people, setPeople] = useState<Member[]>([])
  const [online, setOnline] = useState<string[]>([])
  const [connected, signal] = useState(false)
  const [epochs, setEpoch] = useState({ editor: 0, members: 0, data: 0, domains: 0 })
  useEffect(() => {
    const base = '/projects/' + id
    let active = true,
      stream: EventSource | undefined,
      timer: number | undefined,
      request = 0,
      previous: Pulse | undefined
    const revoked = () => {
      if (active) {
        active = false
        back('账号已退出或项目访问权限已被收回。')
      }
    }
    function failed(e: unknown) {
      if (!active) return
      if (e instanceof CloudError && [401, 403].includes(e.status)) revoked()
      else signal(false)
    }
    async function roster() {
      const ticket = ++request
      const { members } = await cloud<{ members: Member[] }>(base + '/members')
      if (!active || ticket !== request) return
      const mine = members.find((p) => p.id === user.id)
      if (!mine) return revoked()
      setPeople(members)
      setRole(mine.role)
    }
    function update(key?: keyof typeof epochs) {
      if (!active) return
      if (!key || key === 'members') roster().catch(failed)
      setEpoch((s) =>
        key
          ? { ...s, [key]: s[key] + 1 }
          : { editor: s.editor + 1, members: s.members + 1, data: s.data + 1, domains: s.domains + 1 },
      )
    }
    async function pulse() {
      try {
        const next = await cloud<Pulse>(base + '/pulse', 'POST')
        if (!active) return
        if (next.userId !== user.id) return revoked()
        signal(true)
        setRole(next.role)
        setOnline(next.online)
        if (!previous) update()
        else {
          if (next.clock !== previous.clock || next.version !== previous.version) update('editor')
          for (const k of ['members', 'domains', 'data'] as const) if (next[k] !== previous[k]) update(k)
        }
        previous = next
      } catch (e) {
        failed(e)
        previous = undefined
      }
      if (active) timer = window.setTimeout(pulse, document.hidden ? 7500 : 1200)
    }
    if (transport === 'pulse') void pulse()
    else {
      stream = new EventSource('/api/cloud' + base + '/events')
      stream.onopen = () => {
        signal(true)
        update()
      }
      stream.onerror = () => {
        signal(false)
        roster().catch(failed)
      }
      stream.onmessage = ({ data }) => {
        const event = JSON.parse(data)
        switch (event.type) {
          case 'changes':
          case 'revision':
            update('editor')
            break
          case 'members':
          case 'domains':
          case 'data':
            update(event.type)
            break
          case 'presence':
            setOnline(event.online)
            break
          case 'revoked':
            revoked()
            break
        }
      }
    }
    return () => {
      active = false
      stream?.close()
      window.clearTimeout(timer)
    }
  }, [id, user.id, transport, back])
  return { role, people, online, connected, epochs }
}

function Room({
  project,
  user,
  transport,
  back,
  importFile,
}: {
  project: SharedProject
  user: Person
  transport: Session['transport']
  back: (msg?: string) => void
  importFile: Props['importFile']
}) {
  const { id } = project
  const { role, people, online, connected, epochs } = useConnection(id, user, transport, project.role, back)
  const [tab, view] = useState<View>('preview')
  const [html, documentChanged] = useState('')
  const [status, setStatus] = useState<EditorStatus>({
    name: project.name,
    version: 0,
    pending: false,
    dirty: false,
  })
  const [save, submit] = useState(0)
  const [restore, recover] = useState<{ html: string }>()
  const [versions, setVersions] = useState<Revision[]>([])
  const [binding, bind] = useState<Binding>()
  const [requested, askBinding] = useState<Binding>()
  const [error, warn] = useState('')
  const base = '/projects/' + id
  const name = status.name || project.name
  const viewer = role === 'viewer'
  const present = people.filter((p) => online.includes(p.id))
  useEffect(() => {
    if (tab !== 'versions') return
    let active = true
    cloud<{ versions: Revision[] }>(base + '/versions')
      .then((r) => {
        if (active) setVersions(r.versions)
      })
      .catch((e) => {
        if (active) warn(explain(e))
      })
    return () => {
      active = false
    }
  }, [tab, status.version, base])
  useEffect(() => {
    if (!binding) return
    let active = true
    cloud<{ collection: { name: string }; records: { value: unknown }[] }>(base + '/data/' + binding.id)
      .then((r) => {
        if (active)
          bind({
            id: binding.id,
            name: r.collection.name,
            records: r.records.slice(0, 25).map((v) => v.value),
          })
      })
      .catch((e) => {
        if (active) {
          bind(undefined)
          warn(explain(e))
        }
      })
    return () => {
      active = false
    }
  }, [base, binding?.id, epochs.data])
  const preview = useMemo(() => {
    if (!binding?.records) return html
    const json = JSON.stringify(JSON.stringify({ name: binding.name, rows: binding.records })).replaceAll(
      '<',
      '\\u003c',
    )
    return (
      '<!doctype html><script>window.formaData=JSON.parse(' +
      json +
      ')</script>' +
      html.replace(/^\s*<!doctype html>/i, '')
    )
  }, [html, binding])
  const sync = status.error
    ? '同步异常'
    : !connected
      ? '连接中…'
      : status.pending
        ? '同步中…'
        : status.dirty
          ? '草稿已同步'
          : '已同步'
  const split = tab === 'code'
  return (
    <div className="cs-root">
      <div className="cs-top">
        <button
          className="cs-btn"
          title="返回项目列表"
          aria-label="返回项目列表"
          onClick={() => {
            if (!status.pending || confirm('尚有修改未同步，确定离开？')) back()
          }}
        >
          <ArrowLeft />
        </button>
        <b className="cs-name">{name}</b>
        <span className="cs-badge">{roleLabels[role]}</span>
        <div className="cs-spacer" />
        <div className="cs-avatars" title={present.map((p) => p.name).join('、')}>
          {present.slice(0, 4).map((p) => (
            <span key={p.id}>{Array.from(p.name)[0]}</span>
          ))}
          {online.length} 人在线
        </div>
        <button className="cs-btn" onClick={() => view('members')} aria-label="邀请协作者">
          <UserPlus />
          <span>邀请协作者</span>
        </button>
        <button
          className="cs-btn cs-blue"
          disabled={viewer || !status.version || !status.dirty || status.pending || !!status.error}
          onClick={() => submit((n) => n + 1)}
        >
          <Save />
          保存版本
        </button>
      </div>
      <div className="cs-tabs">
        {tabs.map(([key, label, Icon]) => (
          <button className="cs-btn" key={key} aria-pressed={key === tab} onClick={() => view(key)}>
            <Icon />
            {label}
          </button>
        ))}
        <div className="cs-spacer" />
        <button
          className="cs-btn"
          title="复制到本机工作台"
          disabled={!html || status.pending}
          onClick={() => {
            if (confirm('将这份网页复制到本机工作台？副本不包含数据库，后续不会同步。'))
              importFile(name, html)
          }}
        >
          <Download />
          本机副本
        </button>
      </div>
      {error && (
        <div className="cs-notice" role="alert">
          {error}
          <button aria-label="关闭提示" onClick={() => warn('')}>
            <X />
          </button>
        </div>
      )}
      <div className="cs-stage">
        <div className="cs-editor" hidden={!split}>
          <CloudEditor
            projectId={id}
            role={role}
            userId={user.id}
            epoch={epochs.editor}
            onDocument={documentChanged}
            onStatus={setStatus}
            saveRequest={save}
            restore={restore}
          />
        </div>
        {tab === 'preview' || split ? (
          <div className="cs-preview">
            {html && (!binding || binding.records) ? (
              <Preview
                file={{ id: 'collab:' + user.id + ':' + id, html: preview }}
                transient={!!binding}
                warn={warn}
              />
            ) : (
              <div className="cs-empty">{status.error || '正在加载预览…'}</div>
            )}
          </div>
        ) : (
          <div className="cs-scroll">
            <div className={'cs-panel cs-' + tab}>
              {tab === 'members' && (
                <CloudMembers projectId={id} role={role} online={online} epoch={epochs.members} />
              )}
              {tab === 'domains' && (
                <CloudDomains projectId={id} role={role} version={status.version} epoch={epochs.domains} />
              )}
              {tab === 'data' && (
                <CloudData projectId={id} role={role} epoch={epochs.data} bind={askBinding} />
              )}
              {tab === 'versions' && (
                <>
                  <h2>版本历史</h2>
                  <p>恢复后会更新所有成员的草稿。保存为新版本后，所有者可选择发布。</p>
                  {versions.map((v) => (
                    <div key={v.version} className="cs-project">
                      <span className="cs-tile">V{v.version}</span>
                      <span className="cs-name">
                        {v.author}
                        <small>{date(v.updated)}</small>
                      </span>
                      <div className="cs-spacer" />
                      <button
                        disabled={viewer || status.pending || !status.version}
                        className="cs-btn"
                        onClick={async () => {
                          if (
                            !confirm('将当前协作草稿替换为 V' + v.version + '？未保存为版本的修改会被覆盖。')
                          )
                            return
                          try {
                            const r = await cloud<{ html: string }>(base + '/versions/' + v.version)
                            recover({ html: r.html })
                            view('code')
                          } catch (e) {
                            warn(explain(e))
                          }
                        }}
                      >
                        恢复到草稿
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        )}
      </div>
      {requested && (
        <Dialog title="绑定到私有预览" onClose={() => askBinding(undefined)}>
          <p>
            网页代码可以读取「{requested.name}」前 25
            条记录。请先确认你信任项目代码。记录更新会自动刷新预览，数据不会写入版本或公开页面。
          </p>
          <div className="cs-bind-actions">
            <button className="cs-btn" onClick={() => askBinding(undefined)}>
              取消
            </button>
            <button
              className="cs-btn cs-blue"
              onClick={() => {
                bind(requested)
                askBinding(undefined)
                view('preview')
              }}
            >
              允许读取并预览
            </button>
          </div>
        </Dialog>
      )}
      <div className="cs-foot">
        <button onClick={() => view('code')}>
          {connected && !status.error ? <Cloud /> : <CloudOff />}
          {sync}
        </button>
        <button onClick={() => view('versions')}>V{status.version || project.version}</button>
        <div className="cs-spacer" />
        {binding ? (
          <button onClick={() => bind(undefined)} title="断开数据预览">
            <Database />
            {binding.name} · 断开
            <X />
          </button>
        ) : (
          <span className="cs-name">{user.name}</span>
        )}
      </div>
    </div>
  )
}
