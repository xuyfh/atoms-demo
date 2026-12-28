import { useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { appState, saveState } from './store'
import { type AppFile, uid } from './model'

const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; connect-src 'none'"
function isolated(html: string, id: string, channel: string) {
  let initial = '{}'
  try {
    initial = JSON.stringify(appState(id)).replaceAll('<', '\\u003c')
  } catch {
    /* blocked storage */
  }
  const setup = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer">
<script>(() => {
  const channel=${JSON.stringify(channel)};
  const send=(type,data)=>parent.postMessage({channel,type,data},'*');
  const data=new Map(Object.entries(JSON.parse(${JSON.stringify(initial)})));
  const sync=()=>send('state',Object.fromEntries(data));
  const storage={
    get length(){return data.size},
    key:i=>Array.from(data.keys())[i]??null,
    getItem:k=>data.get(String(k))??null,
    setItem(k,v){data.set(String(k),String(v));sync()},
    removeItem(k){data.delete(String(k));sync()},
    clear(){data.clear();sync()}
  };
  Object.defineProperty(window,'localStorage',{value:new Proxy(storage,{
    get:(s,k)=>Reflect.has(s,k)?Reflect.get(s,k):data.get(String(k)),
    set(s,k,v){s.setItem(k,v);return true},
    deleteProperty(s,k){s.removeItem(k);return true}
  })});
  window.addEventListener('error',e=>{if(e.message)send('error',String(e.message).slice(0,100))});
  window.addEventListener('unhandledrejection',()=>send('error','应用的异步操作失败'));
  document.addEventListener('click',e=>{const a=e.target.closest('a[href]');if(a&&!a.getAttribute('href').startsWith('#'))e.preventDefault()},true);
})();<\/script>`
  return '<!doctype html>' + setup + html.replace(/^\s*<!doctype[^>]*>/i, '')
}
export function Preview({ file, warn }: { file: AppFile; warn: (message: string) => void }) {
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
  }, [file])
  return (
    <>
      <iframe
        title={'应用预览 · ' + file.opts.variant}
        sandbox="allow-scripts allow-forms"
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
