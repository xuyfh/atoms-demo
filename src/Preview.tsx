import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { applyStorageChange, watchState } from './store'
import { type AppFile, uid } from './model'
import { Dialog } from './Dialogs'
import { editableText, isDesignTarget, type DesignMode, type DesignTarget, type TextEdit } from './design'
import { isolated, permissions } from './sandbox'
import './design.css'

export function Preview({
  file,
  warn,
  transient = false,
  design = null,
  onSelect,
  onEdit,
  onSections,
  jump,
}: {
  file: Pick<AppFile, 'id' | 'html'> & { opts?: AppFile['opts'] }
  warn: (message: string) => void
  transient?: boolean
  design?: DesignMode
  onSelect?: (target: DesignTarget) => void
  onEdit?: (html: string, summary: string) => void
  onSections?: (sections: string[]) => void
  jump?: { index: number }
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState<TextEdit>()
  const editable = Boolean(file.opts && (onEdit || onSelect))
  const actions = useRef({ warn, design, onSelect, onEdit, onSections })
  actions.current = { warn, design, onSelect, onEdit, onSections }
  const frame = useRef('')
  const pending = useRef(0)
  function syncDesign() {
    if (!frame.current) return
    ref.current?.contentWindow?.postMessage({ channel: frame.current, type: 'design', mode: design }, '*')
  }

  useLayoutEffect(() => {
    const channel = uid()
    frame.current = editable ? channel : ''
    const node = ref.current!
    function receive(event: MessageEvent) {
      if (event.source !== node.contentWindow || event.origin !== 'null' || event.data?.channel !== channel)
        return
      const { type, data } = event.data
      const { warn, design, onSelect, onEdit } = actions.current
      if (
        editable &&
        type === 'sections' &&
        Array.isArray(data) &&
        data.length <= 30 &&
        data.every((item) => typeof item === 'string' && item.length <= 40)
      )
        actions.current.onSections?.(data)
      if (editable && type === 'select' && design === 'select' && isDesignTarget(data)) {
        const { label, selector, text } = data
        onSelect?.({ label, selector, text })
      }
      if (editable && type === 'edit-text' && design === 'text' && onEdit) {
        const request = ++pending.current
        editableText(file.html, data)
          .then((result) => {
            if (request !== pending.current) return
            if (result) setEdit((current) => current ?? result)
            else warn('请选择静态文字。动态内容可通过对话修改。')
          })
          .catch(() => {
            if (request === pending.current) warn('无法定位原文，请重试或通过对话修改。')
          })
      }
      if (type === 'error' && typeof data === 'string') setError(data.slice(0, 100))
      if (transient || type !== 'storage-change') return
      try {
        applyStorageChange(file.id, data)
      } catch {
        warn('应用数据未保存，请检查浏览器存储空间。')
      }
    }
    const stopWatching = transient
      ? undefined
      : watchState(file.id, (data) => {
          node.contentWindow?.postMessage({ channel, type: 'storage-update', data }, '*')
        })
    window.addEventListener('message', receive)
    setError('')
    setEdit(undefined)
    node.srcdoc = isolated(file.html, file.id, channel, editable)
    return () => {
      pending.current++
      stopWatching?.()
      window.removeEventListener('message', receive)
    }
  }, [file.html, file.id, editable, transient])

  useLayoutEffect(() => {
    pending.current++
    setEdit(undefined)
    syncDesign()
  }, [design])

  useLayoutEffect(() => {
    if (jump && frame.current)
      ref.current?.contentWindow?.postMessage(
        { channel: frame.current, type: 'navigate', index: jump.index },
        '*',
      )
  }, [jump])

  return (
    <>
      <iframe
        title={file.opts ? '应用预览 · ' + file.opts.variant : '分享的作品'}
        sandbox={permissions}
        referrerPolicy="no-referrer"
        ref={ref}
        onLoad={syncDesign}
      />
      {edit && design === 'text' && onEdit && (
        <TextEditor edit={edit} onEdit={onEdit} close={() => setEdit(undefined)} />
      )}
      {error && (
        <div className="runtime" role="alert">
          <AlertTriangle size={15} />
          预览出错 · {error}
        </div>
      )}
    </>
  )
}

function TextEditor({
  edit,
  onEdit,
  close,
}: {
  edit: TextEdit
  onEdit: (html: string, summary: string) => void
  close: () => void
}) {
  const [value, setValue] = useState(edit.text)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [])
  const changed = value.trim() && value.trim() !== edit.text
  function save() {
    if (!changed) return
    onEdit(edit.apply(value.trim()), '修改文本「' + edit.text.slice(0, 24) + '」')
    close()
  }
  return (
    <Dialog title="修改文本" onClose={close} className="design-editor">
      <textarea
        ref={field}
        aria-label="修改文本"
        rows={4}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            save()
          }
        }}
      />
      <div className="design-actions">
        <button onClick={close}>取消</button>
        <button className="primary" disabled={!changed} onClick={save}>
          保存
        </button>
      </div>
    </Dialog>
  )
}
