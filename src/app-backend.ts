import { digest } from './digest'

export function validBackend(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)
}

function visitor() {
  const key = 'forma:app-visitor:v1'
  const existing = localStorage.getItem(key)
  if (validBackend(existing)) return existing
  const id = crypto.randomUUID()
  localStorage.setItem(key, id)
  return id
}

async function request(ticket: string, query: object, signal?: AbortSignal) {
  if (!validBackend(ticket)) throw Error('应用链接无效。')
  const response = await fetch('./api/apps/' + ticket, {
    method: 'POST',
    mode: 'same-origin',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'X-Forma-Visitor': visitor() },
    body: JSON.stringify(query),
    signal: AbortSignal.any([AbortSignal.timeout(15000), ...(signal ? [signal] : [])]),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw Error(data?.error || '云端暂时不可用，请稍后重试。')
  return data
}

export async function openApp(ticket: string) {
  const { html, digest: hash } = await request(ticket, { action: 'page' })
  if (typeof html !== 'string' || (await digest(html)) !== hash) throw Error('云端版本校验失败。')
  return { html: html as string, id: 'app:' + ticket, backend: ticket, local: false }
}

// Only the studio owns the app ticket, visitor capability and network transport.
// A sandbox can request a bounded operation on its own release, never pick a URL.
export function appRelay(node: HTMLIFrameElement, channel: string, ticket: string, signal: AbortSignal) {
  let inFlight = 0,
    remaining = 30,
    since = Date.now()
  return async (payload: unknown) => {
    if (!payload || typeof payload !== 'object') return
    const { seq, action, name, id, version, data } = payload as Record<string, unknown>
    if (
      !Number.isSafeInteger(seq) ||
      typeof action !== 'string' ||
      !['list', 'create', 'update', 'remove'].includes(action)
    )
      return
    function answer(value: object) {
      if (!signal.aborted)
        node.contentWindow?.postMessage({ channel, type: 'db-result', data: { seq, ...value } }, '*')
    }
    if (Date.now() - since >= 5000) {
      remaining = 30
      since = Date.now()
    }
    if (inFlight >= 10 || remaining <= 0) return answer({ error: '操作频繁，请稍后重试。' })
    inFlight++
    remaining--
    try {
      const result = await request(ticket, { action, name, id, version, data }, signal)
      if (!Array.isArray(result.rows)) throw Error()
      answer({ rows: result.rows })
    } catch (error) {
      answer({
        error:
          (error instanceof Error && error.name === 'Error' && error.message) || '云端连接中断，请稍后重试。',
      })
    } finally {
      inFlight--
    }
  }
}

// Inserted before the generated application. Probes never access or seed a real service.
export const dbBridge = String.raw`
  const pending=new Map(), watchers=new Map();
  let seq=0;
  window.addEventListener('message',e=>{
    if(e.source!==parent||e.data?.channel!==channel||e.data?.type!=='db-result')return;
    const {seq,rows,error}=e.data.data;
    const result=pending.get(seq);
    if(result){pending.delete(seq);clearTimeout(result.timer);error?result.reject(Error(error)):result.resolve(rows)}
  });
  function call(action,name,row,value){
    if(!connected)return action==='list'?Promise.resolve([]):Promise.reject(Error('此操作需要在线应用链接'));
    return new Promise((resolve,reject)=>{
      const n=++seq;
      const timer=setTimeout(()=>{pending.delete(n);reject(Error('请求超时，请刷新确认结果'))},18000);
      pending.set(n,{resolve,reject,timer});
      send('db-request',{seq:n,action,name,id:row?.id,version:row?.version,data:value})
    })
  }
  function deliver(name,rows){
    const group=watchers.get(name);if(!group)return;
    group.generation++;
    const text=JSON.stringify(rows);
    if(text===group.last)return;
    group.last=text;
    for(const listener of group.listeners)listener.change(rows)
  }
  async function refresh(name,group){
    if(group.busy)return;
    group.busy=true;
    const generation=group.generation;
    try{
      const rows=await call('list',name);
      if(group===watchers.get(name)&&generation===group.generation)deliver(name,rows)
    }catch(error){
      group.last=null;
      for(const listener of group.listeners)listener.error?.(error)
    }finally{group.busy=false}
  }
  function watch(name,change,error){
    if(!watchers.has(name)){
      const group={listeners:new Set(),generation:0};
      watchers.set(name,group);
      group.timer=setInterval(()=>{if(!document.hidden)refresh(name,group)},2500);
    }
    const group=watchers.get(name), listener={change,error};
    group.listeners.add(listener);
    if(group.last)change(JSON.parse(group.last));
    refresh(name,group);
    return ()=>{
      group.listeners.delete(listener);
      if(!group.listeners.size){clearInterval(group.timer);if(group===watchers.get(name))watchers.delete(name)}
    }
  }
  async function write(action,name,row,value){
    const rows=await call(action,name,row,value);
    deliver(name,rows);
    return rows
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)for(const [name,group] of watchers)refresh(name,group)
  });
  window.formaDB=Object.freeze({watch,list:name=>call('list',name),
    create:(name,data)=>write('create',name,null,data),
    update:(name,row,data)=>write('update',name,row,data),
    remove:(name,row)=>write('remove',name,row)
  });
`
