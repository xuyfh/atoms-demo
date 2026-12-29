import { useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { saveState } from './store'
import { type AppFile, uid } from './model'

import { isolated, permissions } from './sandbox'
export function Preview({
  file,
  warn,
}: {
  file: Pick<AppFile, 'id' | 'html'> & { opts?: AppFile['opts'] }
  warn: (message: string) => void
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [error, setError] = useState('')
  const notify = useRef(warn)
  notify.current = warn
  useLayoutEffect(() => {
    const channel = uid()
    const node = ref.current!
    function receive(event: MessageEvent) {
      if (event.source !== node.contentWindow || event.origin !== 'null' || event.data?.channel !== channel)
        return
      const { type, data } = event.data
      if (type === 'error' && typeof data === 'string') setError(data.slice(0, 100))
      if (
        type !== 'state' ||
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        Object.values(data).some((v) => typeof v !== 'string')
      )
        return
      try {
        saveState(file.id, data)
      } catch {
        notify.current('应用数据未保存，请检查浏览器存储空间。')
      }
    }
    window.addEventListener('message', receive)
    setError('')
    node.srcdoc = isolated(file.html, file.id, channel)
    return () => window.removeEventListener('message', receive)
  }, [file.html, file.id])
  return (
    <>
      <iframe
        title={file.opts ? '应用预览 · ' + file.opts.variant : '分享的作品'}
        sandbox={permissions}
        referrerPolicy="no-referrer"
        ref={ref}
      />
      {error && (
        <div className="runtime" role="alert">
          <AlertTriangle size={15} />
          预览出错 · {error}
        </div>
      )}
    </>
  )
}
