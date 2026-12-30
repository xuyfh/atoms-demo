import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, Link2, UserMinus, UserPlus } from 'lucide-react'
import { cloud, roleLabels, explain, type Role } from './cloud-api'
import './cloud-members.css'

type Props = { projectId: string; role: Role; epoch: number; online: string[] }
type Member = { id: string; name: string; role: Role }
type Access = Exclude<Role, 'owner'>
type Invite = { id: string; role: Access; expires: number }
type Roster = { members: Member[]; invites: Invite[] }
type Decision =
  | { kind: 'remove'; member: Member }
  | { kind: 'change'; member: Member; role: Access }
  | { kind: 'revoke'; invite: Invite }

function Permission({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string
  value: Access
  onChange: (role: Access) => void
  disabled: boolean
}) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === 'editor' ? 'editor' : 'viewer')}
    >
      <option value="viewer">{roleLabels.viewer}</option>
      <option value="editor">{roleLabels.editor}</option>
    </select>
  )
}

function ShareLink({ url }: { url: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setNotice('已复制')
    } catch {
      input.current?.select()
      setNotice('请手动复制')
    }
  }
  return (
    <div className="members-line members-link">
      <input
        aria-label="邀请链接"
        ref={input}
        value={url}
        readOnly
        onClick={(e) => e.currentTarget.select()}
      />
      <button type="button" onClick={copy} aria-label="复制邀请链接" aria-live="polite">
        {notice === '已复制' ? <Check /> : <Copy />}
        {notice || '复制链接'}
      </button>
    </div>
  )
}

function Confirmation({
  choice,
  disabled,
  confirm,
  cancel,
}: {
  choice: Decision
  disabled: boolean
  confirm: () => void
  cancel: () => void
}) {
  const message =
    choice.kind === 'revoke'
      ? '撤销后，该链接将立即失效。'
      : choice.kind === 'remove'
        ? `移除后，${choice.member.name} 将无法再访问此项目。`
        : `将 ${choice.member.name} 的权限改为${roleLabels[choice.role]}？`
  return (
    <div className="members-confirm">
      <p>{message}</p>
      <div className="members-line">
        <button type="button" disabled={disabled} onClick={cancel}>
          取消
        </button>
        <button
          type="button"
          className={choice.kind === 'change' ? 'members-primary' : 'members-danger'}
          disabled={disabled}
          onClick={confirm}
        >
          {choice.kind === 'revoke' ? '确认撤销' : choice.kind === 'remove' ? '确认移除' : '确认更改'}
        </button>
      </div>
    </div>
  )
}

export function CloudMembers(props: Props) {
  // Never carry an invitation token or a pending action across projects or permission changes.
  return <RosterPanel key={props.projectId + ':' + props.role} {...props} />
}

function RosterPanel({ projectId, role, epoch, online }: Props) {
  const owner = role === 'owner'
  const base = '/projects/' + encodeURIComponent(projectId)
  const [roster, setRoster] = useState<Roster | null>(null)
  const [permission, setPermission] = useState<Access>('viewer')
  const [link, setLink] = useState<{ id: string; url: string } | null>(null)
  const [choice, setChoice] = useState<Decision | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const sequence = useRef(0)

  const reload = useCallback(async () => {
    const request = ++sequence.current
    try {
      const result = await cloud<Roster>(base + '/members')
      if (request !== sequence.current) return
      setRoster(result)
      setLink((prev) => (prev && result.invites.some((i) => i.id === prev.id) ? prev : null))
      setChoice((prev) => {
        if (!prev) return null
        if (prev.kind === 'revoke') return result.invites.some((i) => i.id === prev.invite.id) ? prev : null
        return result.members.some((m) => m.id === prev.member.id && m.role === prev.member.role)
          ? prev
          : null
      })
      setLoadError('')
    } catch (e) {
      if (request === sequence.current) setLoadError(explain(e))
    }
  }, [base])

  useEffect(() => {
    void reload()
    return () => {
      sequence.current++
    }
  }, [epoch, reload])

  useEffect(() => {
    if (!roster?.invites.length) return
    const expires = Math.min(...roster.invites.map((i) => i.expires))
    const timer = setTimeout(
      () => {
        setRoster((prev) => prev && { ...prev, invites: prev.invites.filter((i) => i.expires > Date.now()) })
        setLink((prev) =>
          prev && roster.invites.some((i) => i.id === prev.id && i.expires > Date.now()) ? prev : null,
        )
      },
      Math.max(expires - Date.now(), 0) + 50,
    )
    return () => clearTimeout(timer)
  }, [roster])

  async function perform(action: Decision | null) {
    if (busy || !owner) return
    setBusy(true)
    setError('')
    try {
      if (!action) {
        const result = await cloud<{ token: string; id: string }>(base + '/invites', 'POST', {
          role: permission,
        })
        setLink({ id: result.id, url: new URL('./?team=1#invite=' + result.token, location.href).href })
      } else if (action.kind === 'revoke') {
        await cloud(base + '/invites/' + encodeURIComponent(action.invite.id), 'DELETE')
        setLink((prev) => (prev?.id === action.invite.id ? null : prev))
      } else {
        const path = base + '/members/' + encodeURIComponent(action.member.id)
        if (action.kind === 'change') await cloud(path, 'PATCH', { role: action.role })
        else await cloud(path, 'DELETE')
      }
      setChoice(null)
    } catch (e) {
      setError(explain(e))
    } finally {
      await reload()
      setBusy(false)
    }
  }

  const confirmation = choice && (
    <Confirmation
      choice={choice}
      disabled={busy}
      confirm={() => void perform(choice)}
      cancel={() => setChoice(null)}
    />
  )
  const onlineUsers = new Set(online)
  const active = roster?.members.filter((m) => onlineUsers.has(m.id)).length
  return (
    <div className="cloud-members" aria-busy={busy}>
      {owner && (
        <div className="members-create">
          <h2>
            <UserPlus />
            邀请协作者
          </h2>
          <p>每个链接限 1 人使用，24 小时内有效。请在离开面板前复制链接。</p>
          <div className="members-line">
            <Permission label="邀请权限" value={permission} disabled={busy} onChange={setPermission} />
            <button
              type="button"
              className="members-primary"
              disabled={busy}
              onClick={() => void perform(null)}
            >
              <Link2 />
              生成邀请链接
            </button>
          </div>
          <small>
            {permission === 'viewer' ? '查看者可以浏览项目和历史版本。' : '编辑者可以编辑项目并保存新版本。'}
          </small>
          {link && <ShareLink key={link.id} url={link.url} />}
        </div>
      )}
      {error && (
        <p className="members-error" role="alert">
          {error}
        </p>
      )}
      {loadError && (
        <div className="members-line members-error" role="alert">
          {loadError}
          <button type="button" onClick={() => void reload()}>
            重试
          </button>
        </div>
      )}
      {!roster && !loadError && <p role="status">正在加载成员…</p>}
      {owner && roster && roster.invites.length > 0 && (
        <div>
          <h3>已邀请 · {roster.invites.length}</h3>
          {roster.invites.map((invite) => (
            <div key={invite.id} className="members-item">
              <div className="members-line">
                <span className="members-avatar">
                  <Link2 />
                </span>
                <div className="members-info">
                  <b>
                    {roleLabels[invite.role]}
                    {invite.id === link?.id && ' · 当前链接'}
                  </b>
                  <small>
                    {new Date(invite.expires).toLocaleString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    到期
                  </small>
                </div>
                <button type="button" disabled={busy} onClick={() => setChoice({ kind: 'revoke', invite })}>
                  撤销链接
                </button>
              </div>
              {choice?.kind === 'revoke' && choice.invite.id === invite.id && confirmation}
            </div>
          ))}
        </div>
      )}
      {roster && (
        <div>
          <h3>
            已加入 · {roster.members.length}
            <small>{active} 人在线</small>
          </h3>
          {roster.members.map((member) => {
            const isOnline = onlineUsers.has(member.id)
            const pending = choice && choice.kind !== 'revoke' && choice.member.id === member.id
            return (
              <div key={member.id} className="members-item">
                <div className="members-line">
                  <span aria-hidden="true" className="members-avatar">
                    {Array.from(member.name)[0]?.toUpperCase()}
                  </span>
                  <div className="members-info">
                    <b>{member.name}</b>
                    <small className={isOnline ? 'members-here' : 'members-away'}>
                      {isOnline ? '在线' : '离线'}
                    </small>
                  </div>
                  {owner && member.role !== 'owner' ? (
                    <>
                      <Permission
                        label={`更改 ${member.name} 的权限`}
                        value={pending && choice.kind === 'change' ? choice.role : member.role}
                        disabled={busy}
                        onChange={(next) =>
                          setChoice(next === member.role ? null : { kind: 'change', member, role: next })
                        }
                      />
                      <button
                        type="button"
                        className="members-remove"
                        disabled={busy}
                        title="移除成员"
                        aria-label={'移除 ' + member.name}
                        onClick={() => setChoice({ kind: 'remove', member })}
                      >
                        <UserMinus />
                      </button>
                    </>
                  ) : (
                    <span className="members-badge">{roleLabels[member.role]}</span>
                  )}
                </div>
                {pending && confirmation}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
