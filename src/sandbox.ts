import { startStep, type Report } from './runs'
import { appState } from './store'
import { uid, type AppFile } from './model'
import { designBridge } from './design'
import { dbBridge } from './app-backend'

export const permissions = 'allow-scripts allow-forms'
const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; connect-src 'none'"
// Only included for a progressively loaded scene. Decode offscreen, then
// change the matching image in place without replacing the interactive frame.
const sceneBridge = `
  window.addEventListener('load',()=>send('scene-ready'),{once:true});
  async function upgradeScene(e){
    if(e.source!==parent||e.data?.channel!==channel||e.data?.type!=='scene')return;
    window.removeEventListener('message',upgradeScene);
    const {src,width,height,bytes}=e.data;
    const target=Array.from(document.images).find(img=>img.getAttribute('src')===src);
    if(!target)return;
    let url;
    try{
      url=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));
      const hd=new Image();
      hd.src=url;
      await hd.decode();
      if(hd.naturalWidth!==width||hd.naturalHeight!==height)throw Error();
      if(!target.isConnected||target.getAttribute('src')!==src){URL.revokeObjectURL(url);return}
      target.src=url;
      window.addEventListener('pagehide',event=>{if(!event.persisted)URL.revokeObjectURL(url)});
    }catch{
      if(url)URL.revokeObjectURL(url);
      window.addEventListener('message',upgradeScene);
      send('scene-failed')
    }
  }
  window.addEventListener('message',upgradeScene);
`

export function isolated(
  html: string,
  id: string | undefined,
  channel: string,
  editable = false,
  upgrade = false,
  connected = false,
) {
  let initial = '{}'
  try {
    if (id) initial = JSON.stringify(appState(id)).replaceAll('<', '\\u003c')
  } catch {
    /* blocked storage */
  }
  const setup = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer">
<script>(() => {
  const channel=${JSON.stringify(channel)};
  const send=(type,data)=>parent.postMessage({channel,type,data},'*');
  ${connected || html.includes('forma-backend') ? 'const connected=' + connected + ';' + dbBridge : ''}
  ${upgrade ? sceneBridge : ''}
  ${editable && id !== undefined ? designBridge : ''}
  if(${id === undefined}){
    const report=()=>{
      const elements=document.querySelectorAll('button,input:not([type=hidden]),select,textarea,canvas,[role=button],[contenteditable=true]');
      send('report',{
        controls:[...elements].filter(e=>e.getClientRects().length).length,
        overflow:document.documentElement.scrollWidth>window.innerWidth+1
      })
    };
    window.addEventListener('load',()=>setTimeout(report,80),{once:true});
  }
  const data=new Map(Object.entries(JSON.parse(${JSON.stringify(initial)})));
  window.addEventListener('message',e=>{
    if(e.source!==parent||e.data?.channel!==channel||e.data?.type!=='storage-update')return;
    const change=e.data.data;
    if(!change.length)data.clear();
    else if(change.length===1)data.delete(change[0]);
    else data.set(change[0],change[1])
  });
  const storage={
    get length(){return data.size},
    key:i=>Array.from(data.keys())[i]??null,
    getItem:k=>data.get(String(k))??null,
    setItem(k,v){k=String(k);v=String(v);data.set(k,v);send('storage-change',[k,v])},
    removeItem(k){k=String(k);data.delete(k);send('storage-change',[k])},
    clear(){data.clear();send('storage-change',[])}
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
// Use a disposable frame for each width. Never copy real user data into a test run.
function probe(html: string, width: number, signal: AbortSignal): Promise<string[]> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const node = document.createElement('iframe')
    node.setAttribute('sandbox', permissions)
    node.referrerPolicy = 'no-referrer'
    node.tabIndex = -1
    node.inert = true
    node.setAttribute('aria-hidden', 'true')
    node.style.cssText =
      'position:fixed;top:0;left:-3000px;width:' +
      width +
      'px;height:760px;border:none;visibility:hidden;pointer-events:none'
    const channel = uid()
    const findings = new Set<string>()
    const timeout = window.setTimeout(() => {
      findings.add('启动检查超时')
      finish()
    }, 4500)
    function finish() {
      clearTimeout(timeout)
      window.removeEventListener('message', receive)
      signal.removeEventListener('abort', finish)
      node.remove()
      if (signal.aborted) reject(signal.reason)
      else resolve(Array.from(findings))
    }
    function receive(event: MessageEvent) {
      if (event.source !== node.contentWindow || event.origin !== 'null' || event.data?.channel !== channel)
        return
      const { type, data } = event.data
      // Only send fixed diagnostic categories to a repair model.
      if (type === 'error') findings.add('启动时发生脚本错误')
      if (type === 'report' && Number.isSafeInteger(data?.controls) && typeof data?.overflow === 'boolean') {
        if (data.controls < 1) findings.add('未发现常用交互控件')
        if (data.overflow) findings.add(width + 'px 宽度下有横向溢出')
        finish()
      }
    }
    signal.addEventListener('abort', finish, { once: true })
    window.addEventListener('message', receive)
    node.srcdoc = isolated(html, undefined, channel)
    document.body.append(node)
  })
}
export async function check(file: AppFile, signal: AbortSignal, report: Report) {
  const both = await Promise.all(
    [375, 960].map(async (width) => {
      const finish = startStep(report, 'check', '试运行 · ' + width + 'px')
      const issues = await probe(file.html, width, signal)
      finish(issues.length ? issues.join('、') : '未发现启动报错、交互控件缺失或横向溢出。', !!issues.length)
      return issues
    }),
  )
  return { ...file, issues: [...new Set(both.flat())] }
}
