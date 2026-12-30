import { useEffect, useRef, useState } from 'react'
import { collab, getSyncedVersion, receiveUpdates, sendableUpdates } from '@codemirror/collab'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { ChangeSet, Compartment, EditorState, StateField, type Text, Transaction } from '@codemirror/state'
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view'
import { cloud, CloudError, explain, type Role } from './cloud-api'
import { MAX_HTML, PAGE_LIMIT_LABEL } from './limits.mjs'
import './cloud-editor.css'

export type EditorStatus = {
  version: number
  name: string
  pending: boolean
  dirty: boolean
  error?: string
}

type Props = {
  projectId: string
  userId: string
  role: Role
  epoch: number
  onDocument: (html: string) => void
  onStatus: (status: EditorStatus) => void
  saveRequest: number
  restore?: { html: string }
}

type Revision = { version: number; savedClock: number; name: string }
type DocumentState = Revision & { clock: number; html: string }
type Changes = Revision & { clock: number; updates: { changes: unknown; clientID: string }[] }

const initial: EditorStatus = { version: 0, name: '', pending: false, dirty: false }
const encoder = new TextEncoder()
// Reject oversized edits before they enter the replication queue. Recount only
// the changed ranges so a single keypress doesn't encode all inlined assets.
const bytes = StateField.define<number>({
  create: (state) => encoder.encode(state.doc.toString()).byteLength,
  update(count, tr) {
    tr.changes.iterChanges((from, to, _a, _b, text) => {
      count +=
        encoder.encode(text.toString()).length - encoder.encode(tr.startState.sliceDoc(from, to)).length
    })
    return count
  },
})

function permissions(role: Role) {
  const viewer = role === 'viewer'
  return [
    EditorState.readOnly.of(viewer),
    EditorView.editable.of(!viewer),
    EditorView.contentAttributes.of({
      'aria-label': '协作源码',
      'aria-readonly': String(viewer),
      tabindex: '0',
      spellcheck: 'false',
      autocapitalize: 'off',
    }),
  ]
}

function connect(element: HTMLElement, props: Props, render: (state: EditorStatus) => void) {
  const endpoint = '/projects/' + encodeURIComponent(props.projectId) + '/live'
  const access = new Compartment()
  let view: EditorView | undefined
  let revision: Revision = { name: '', version: 0, savedClock: 0 }
  let status = initial
  let error: string | undefined
  let saving = false
  let reloadDocument: Text | undefined
  let closed = false
  let busy = false
  let queued = false
  let retries = 0
  let timer = 0
  let deadline = Infinity
  let preview = 0

  function report() {
    const pending = !!view && sendableUpdates(view.state).length > 0
    const next = {
      version: revision.version,
      name: revision.name,
      pending: pending || saving,
      dirty: pending || (!!view && getSyncedVersion(view.state) !== revision.savedClock),
      error: pending && props.role === 'viewer' ? '已切换为只读。请下载尚未同步的修改。' : error,
    }
    if (
      Object.keys(next).every((key) => next[key as keyof EditorStatus] === status[key as keyof EditorStatus])
    )
      return
    status = next
    render(next)
    props.onStatus(next)
  }

  function publish() {
    if (view) props.onDocument(view.state.doc.toString())
  }

  function save() {
    if (!view || saving || props.role === 'viewer') return
    saving = true
    report()
    schedule()
  }

  function install(doc: DocumentState) {
    const state = EditorState.create({
      doc: doc.html,
      extensions: [
        EditorState.lineSeparator.of('\n'),
        bytes,
        collab({ clientID: props.userId + ':' + crypto.randomUUID(), startVersion: doc.clock }),
        access.of(permissions(props.role)),
        lineNumbers(),
        highlightActiveLine(),
        history(),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              save()
              return true
            },
          },
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorState.changeFilter.of((tr) => {
          if (!tr.docChanged) return true
          if (tr.startState.readOnly) return false
          if (tr.state.field(bytes) <= MAX_HTML) return true
          error = '该修改会让网页超过 ' + PAGE_LIMIT_LABEL + '，请缩小素材后重试。'
          report()
          return false
        }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return
          clearTimeout(preview)
          preview = window.setTimeout(publish, 350)
          if (update.transactions.some((t) => t.docChanged && !t.annotation(Transaction.remote))) {
            report()
            schedule(150)
          }
        }),
      ],
    })
    if (view) view.setState(state)
    else view = new EditorView({ state, parent: element })
    clearTimeout(preview)
    publish()
  }

  // Throttle the first edit in a burst, so continuous typing does not starve
  // other collaborators of updates. A save or remote notification can flush it.
  function schedule(delay = 0) {
    if (closed) return
    if (busy) {
      queued = true
      return
    }
    const due = performance.now() + delay
    if (deadline <= due) return
    deadline = due
    clearTimeout(timer)
    timer = window.setTimeout(sync, delay)
  }

  // One in-flight write per client. SSE notifications, typing and reconnects
  // can all arrive during a request. Apply the reply against the *current*
  // state so CodeMirror rebases any edits typed since the request began.
  async function sync() {
    if (closed) return
    deadline = Infinity
    busy = true
    queued = false
    const opening = reloadDocument === view?.state.doc
    reloadDocument = undefined
    let committing = false
    let retryDelay = 0
    try {
      if (!view || opening) {
        const previous = view?.state.doc
        const doc = await cloud<DocumentState>(endpoint)
        if (closed) return
        if (view?.state.doc !== previous) {
          error = '重新载入期间产生了新修改，已保留当前草稿。'
          return
        }
        install(doc)
        revision = { version: doc.version, savedClock: doc.savedClock, name: doc.name }
      } else {
        const clock = getSyncedVersion(view.state)
        const updates =
          props.role === 'viewer'
            ? []
            : sendableUpdates(view.state)
                .slice(0, 128)
                .map(({ changes, clientID }) => ({ changes: changes.toJSON(), clientID }))
        const result = await cloud<Changes>(endpoint + '/changes', 'POST', { clock, updates })
        if (closed) return
        if (result.clock !== clock + result.updates.length) throw Error('协作记录不完整，请重新载入。')
        if (result.updates.length) {
          view.dispatch(
            receiveUpdates(
              view.state,
              result.updates.map(({ clientID, changes }) => ({
                clientID,
                changes: ChangeSet.fromJSON(changes),
              })),
            ),
          )
        }
        revision = { version: result.version, savedClock: result.savedClock, name: result.name }
        if (props.role !== 'viewer' && sendableUpdates(view.state).length) queued = true
        else if (saving && props.role !== 'viewer') {
          // Do not replay a version save after an ambiguous network failure.
          // A pull will discover any snapshot that was already committed.
          try {
            committing = true
            revision = await cloud<Revision>(endpoint + '/save', 'POST', {
              clock: result.clock,
              version: revision.version,
              name: revision.name,
            })
          } finally {
            saving = false
          }
        }
      }
      retries = 0
      error = undefined
    } catch (e) {
      if (closed) return
      error = explain(e)
      const code = e instanceof CloudError ? e.status : undefined
      if (code === 0 || code === 429 || (code && code >= 500)) {
        retryDelay = Math.min(30000, 1000 * 2 ** retries++)
      } else {
        saving = false
        // If history has expired, refresh only an unmodified document.
        if (code === 409 && view && !opening && !sendableUpdates(view.state).length) {
          if (!committing) reloadDocument = view.state.doc
          queued = true
        }
      }
    } finally {
      busy = false
      if (!closed) {
        report()
        if (queued || retryDelay) schedule(retryDelay)
      }
    }
  }

  function wake() {
    if (!document.hidden) schedule()
  }
  function guard(event: BeforeUnloadEvent) {
    if (!status.pending) return
    event.preventDefault()
    event.returnValue = true
  }
  window.addEventListener('online', wake)
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('beforeunload', guard)
  render(initial)
  props.onStatus(initial)
  schedule()

  return {
    observe(next: Props) {
      const prev = props
      props = next
      if (props.role !== prev.role) {
        if (props.role === 'viewer') saving = false
        view?.dispatch({ effects: access.reconfigure(permissions(props.role)) })
        report()
        schedule()
      }
      if (props.epoch !== prev.epoch) schedule()
      if (props.restore && props.restore !== prev.restore && view && props.role !== 'viewer') {
        if (status.pending && !window.confirm('替换当前源码会覆盖尚未同步的修改，继续恢复吗？')) return
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: props.restore.html } })
      }
      if (props.saveRequest > prev.saveRequest) save()
    },
    retry: () => schedule(),
    reload() {
      if (busy || (status.pending && !window.confirm('重新载入会丢弃尚未同步的本地修改，确定继续吗？')))
        return
      reloadDocument = view?.state.doc
      saving = false
      schedule()
    },
    download() {
      if (!view) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(
        new Blob([view.state.doc.toString()], { type: 'text/plain;charset=utf-8' }),
      )
      link.download = '本地草稿.txt'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    },
    close() {
      closed = true
      clearTimeout(timer)
      clearTimeout(preview)
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('beforeunload', guard)
      view?.destroy()
    },
  }
}

export function CloudEditor(props: Props) {
  const element = useRef<HTMLDivElement>(null)
  const session = useRef<ReturnType<typeof connect> | null>(null)
  const [status, render] = useState(initial)
  useEffect(() => {
    const current = connect(element.current!, props, render)
    session.current = current
    return () => {
      current.close()
      session.current = null
    }
  }, [props.projectId, props.userId])
  useEffect(() => {
    session.current?.observe(props)
  })
  return (
    <div className="cloud-source">
      {status.error ? (
        <div className="cloud-source-error" role="alert">
          <span>{status.error}</span>
          <button onClick={() => session.current?.retry()}>重试同步</button>
          {status.pending && <button onClick={() => session.current?.download()}>下载草稿</button>}
          {status.version > 0 && <button onClick={() => session.current?.reload()}>重新载入</button>}
        </div>
      ) : status.version === 0 ? (
        <div className="cloud-source-wait" role="status">
          正在打开协作源码…
        </div>
      ) : null}
      <div className="cloud-source-document" ref={element} />
    </div>
  )
}
