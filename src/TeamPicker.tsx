import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { AtSign, CornerDownLeft, PlayCircle, UsersRound, X } from 'lucide-react'
import { MemberFace } from './TeamFaces'
import { members, teamUsage, type Actor } from './team'
import { MAX_DESK_PROMPT } from './desk-protocol.mjs'
import './team-picker.css'

export type TeamControls = {
  available: boolean
  team: boolean
  teamLock?: string
  usage?: string
  setTeam: (on: boolean) => void
  teamExample: () => void
  recipient: Actor | undefined
  setRecipient: (actor: Actor | undefined) => void
}

export function TeamMenu({ available, team, setTeam, teamExample, teamLock, usage }: TeamControls) {
  const id = useId()
  return (
    <div className="team-entry">
      <button
        role="switch"
        aria-label="团队模式"
        aria-checked={team}
        aria-describedby={id}
        disabled={!available || !!teamLock}
        onClick={() => setTeam(!team)}
      >
        <UsersRound />
        <span>团队模式</span>
        <i aria-hidden="true" />
      </button>
      <small id={id}>
        Mike 协调团队，输入 @ 指定协作重点。
        {teamLock ?? (available ? (usage ?? teamUsage) : '启用需选用在线的 Codex 远程演示或本机 Codex CLI。')}
      </small>
      <button onClick={teamExample}>
        <PlayCircle />
        体验团队回放
      </button>
    </div>
  )
}

export function TeamStrip({
  recipient,
  setRecipient,
  setTeam,
  teamLock,
  mention,
  busy,
}: TeamControls & { mention?: () => void; busy?: boolean }) {
  return (
    <div className="team-strip">
      <span>
        <MemberFace actor="mike" />
        Mike 协调
      </span>
      {recipient ? (
        <button
          className="team-recipient"
          aria-label="移除成员"
          title={'移除 @' + members[recipient].name}
          disabled={busy}
          onClick={() => setRecipient(undefined)}
        >
          @{members[recipient].name} <X />
        </button>
      ) : (
        mention && (
          <button aria-label="指定成员" onClick={mention} disabled={busy}>
            <AtSign />
            指定成员
          </button>
        )
      )}
      {!teamLock && (
        <button aria-label="切回单人模式" onClick={() => setTeam(false)} disabled={busy}>
          切回单人
        </button>
      )}
    </div>
  )
}

const actors = Object.keys(members) as Actor[]

// Match just the token at the caret. Addresses and surrounding text stay in the user's draft.
function mentionAt(field: HTMLTextAreaElement) {
  const { value, selectionStart: end, selectionEnd } = field
  if (end !== selectionEnd) return
  const match = /(?:^|[^a-z0-9_.%+@-])[@＠]([a-z\u3400-\u9fff]*)$/i.exec(value.slice(0, end))
  if (!match) return
  const query = match[1].toLowerCase()
  return { value, start: end - query.length - 1, end, query }
}

type Props = {
  controls: TeamControls
  field: RefObject<HTMLTextAreaElement | null>
  input: string
  update: (value: string) => void
  submit: () => void
  busy: boolean
  queueing: boolean
  placeholder: string
}

export function TeamPicker({ controls, field, input, update, submit, busy, queueing, placeholder }: Props) {
  const { team, available, setTeam, recipient, setRecipient, teamExample } = controls
  const [token, setToken] = useState<ReturnType<typeof mentionAt>>()
  const [index, highlight] = useState(0)
  const listId = useId()
  const caret = useRef<number>(undefined)
  const current = !busy && token?.value === input ? token : undefined
  const results = current
    ? actors.filter((actor) => {
        const { name, role } = members[actor]
        return name.toLowerCase().startsWith(current.query) || role.startsWith(current.query)
      })
    : []
  const showing = results.length > 0
  const selected = results[index] ?? results[0]
  function track(el: HTMLTextAreaElement) {
    setToken(mentionAt(el))
    highlight(0)
  }
  function open() {
    const el = field.current!
    el.focus()
    setToken(mentionAt(el) ?? { value: input, start: el.selectionStart, end: el.selectionStart, query: '' })
    highlight(0)
  }
  function choose(actor: Actor) {
    if (!team || !current) return
    setToken(undefined)
    setRecipient(actor)
    field.current?.focus()
    if (current.start !== current.end) {
      caret.current = current.start
      update(input.slice(0, current.start) + input.slice(current.end))
    }
  }
  useLayoutEffect(() => {
    if (caret.current === undefined) return
    field.current?.setSelectionRange(caret.current, caret.current)
    caret.current = undefined
  }, [input, field])
  useLayoutEffect(() => {
    if (showing && team) document.getElementById(listId + selected)?.scrollIntoView({ block: 'nearest' })
  }, [showing, team, selected, listId])
  function key(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    const el = event.currentTarget
    if (showing) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setToken(undefined)
        return
      }
      if (team && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault()
        const direction = event.key === 'ArrowDown' ? 1 : -1
        highlight((index + direction + results.length) % results.length)
        return
      }
      if (!event.shiftKey && (event.key === 'Enter' || (team && event.key === 'Tab'))) {
        event.preventDefault()
        if (team) choose(selected)
        return
      }
    }
    if (
      team &&
      !busy &&
      recipient &&
      el.selectionStart === 0 &&
      el.selectionEnd === 0 &&
      (event.key === 'Backspace' || (!input && event.key === 'Delete'))
    ) {
      event.preventDefault()
      setRecipient(undefined)
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }
  return (
    <>
      {team && !queueing && <TeamStrip {...controls} busy={busy} mention={open} />}
      <div
        className="member-field"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setToken(undefined)
        }}
      >
        <textarea
          ref={field}
          aria-label="应用需求"
          rows={2}
          maxLength={MAX_DESK_PROMPT}
          value={input}
          disabled={busy && !queueing}
          placeholder={placeholder}
          aria-autocomplete="list"
          aria-controls={showing ? listId : undefined}
          aria-activedescendant={showing && team ? listId + selected : undefined}
          onChange={(e) => {
            update(e.target.value)
            track(e.target)
          }}
          onClick={() => setToken(undefined)}
          onKeyDown={key}
          onKeyUp={(e) => {
            if (['ArrowLeft', 'ArrowRight', 'End', 'Home'].includes(e.key)) setToken(undefined)
          }}
        />
        {showing && (
          <div className="member-options" onMouseDown={(e) => e.preventDefault()}>
            {team ? (
              <>
                <div className="member-options-title">
                  指定协作重点<small>↑ ↓ 选择　↵ 确认</small>
                </div>
                <div role="listbox" aria-label="团队成员" id={listId}>
                  {results.map((actor, i) => (
                    <button
                      key={actor}
                      id={listId + actor}
                      role="option"
                      aria-selected={actor === selected}
                      tabIndex={-1}
                      onMouseMove={() => highlight(i)}
                      onClick={() => choose(actor)}
                    >
                      <MemberFace actor={actor} />
                      <span>
                        <b>{members[actor].name}</b> {members[actor].role}
                        <small>{members[actor].description}</small>
                      </span>
                      {actor === selected && <CornerDownLeft />}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="member-hint" role="status" id={listId}>
                <b>请先开启团队模式，再 @ 成员</b>
                <small>
                  {available
                    ? (controls.teamLock ?? 'Mike 将协调团队。' + (controls.usage ?? teamUsage))
                    : '团队模式需要 Codex 远程演示或本机 Codex CLI。可以先看一次协作回放。'}
                </small>
                {available && !controls.teamLock ? (
                  <button
                    onClick={() => {
                      setTeam(true)
                      field.current?.focus()
                    }}
                  >
                    开启团队模式
                  </button>
                ) : (
                  <button onClick={teamExample}>体验团队回放</button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}
